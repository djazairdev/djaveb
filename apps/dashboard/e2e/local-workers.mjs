import { spawn, spawnSync } from 'node:child_process';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiProxyHeaders } from './proxy-headers.mjs';

const dashboardRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const apiRoot = resolve(dashboardRoot, '../api');
const root = resolve(apiRoot, '../..');
const runtimePath = await mkdtemp(join(tmpdir(), 'djaveb-e2e-'));
const persistencePath = join(runtimePath, 'wrangler-state');
const keyPath = join(runtimePath, 'localhost-key.pem');
const certificatePath = join(runtimePath, 'localhost-cert.pem');
const processes = [];
const processErrors = new WeakMap();
const startupDiagnostics = new WeakMap();
const startupStderrLimit = 4_096;
let proxy;
let readinessServer;
let stopPromise;

const execute = (command, args, cwd, environment = process.env) => {
  const result = spawnSync(command, args, { cwd, env: environment, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
};

const start = (command, args, cwd, environment = process.env, captureStartupStderr = false) => {
  const child = spawn(command, args, {
    cwd,
    env: environment,
    detached: true,
    stdio: captureStartupStderr ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  processes.push(child);
  child.once('error', (error) => {
    const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : undefined;
    const name = /^[A-Za-z][A-Za-z0-9]*Error$/.test(error.name) ? error.name : 'Error';
    processErrors.set(child, { code, name });
    process.exitCode = 1;
  });
  if (captureStartupStderr) {
    const diagnostics = {
      ready: false,
      output: '',
      truncated: false,
    };
    startupDiagnostics.set(child, diagnostics);
    child.stdout.resume();
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (output) => {
      if (diagnostics.ready) return;
      const remaining = startupStderrLimit - diagnostics.output.length;
      if (remaining <= 0) {
        diagnostics.truncated = true;
        return;
      }
      diagnostics.output += output.slice(0, remaining);
      if (output.length > remaining) diagnostics.truncated = true;
    });
  }
  return child;
};

const stop = () => {
  stopPromise ??= (async () => {
    proxy?.close();
    readinessServer?.close();
    for (const child of processes) {
      if (!child.pid) continue;
      try { process.kill(-child.pid, 'SIGTERM'); } catch { if (child.exitCode === null) child.kill('SIGTERM'); }
    }
    await Promise.all(processes.map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      await Promise.race([
        new Promise((resolvePromise) => child.once('exit', resolvePromise)),
        new Promise((resolvePromise) => setTimeout(resolvePromise, 2_000)),
      ]);
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
      }
    }));
    await rm(runtimePath, { recursive: true, force: true });
  })();
  return stopPromise;
};

const waitFor = async (url, label, child) => {
  const deadline = Date.now() + 90_000;
  let lastFailure = 'no response';
  while (Date.now() < deadline) {
    const processError = processErrors.get(child);
    if (processError) {
      throw new Error(`${label} failed to spawn (${processError.code ?? processError.name})`);
    }
    if (child.exitCode !== null) throw new Error(`${label} exited before readiness (code ${child.exitCode})`);
    if (child.signalCode !== null) throw new Error(`${label} exited before readiness (signal ${child.signalCode})`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) {
        const diagnostics = startupDiagnostics.get(child);
        if (diagnostics) {
          diagnostics.ready = true;
          diagnostics.output = '';
        }
        return;
      }
      lastFailure = `HTTP ${response.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.name : 'unknown error';
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 400));
  }
  throw new Error(`${label} did not become ready (${lastFailure})`);
};

const assertPortAvailable = async (port, label) => new Promise((resolvePromise, rejectPromise) => {
  const socket = createConnection({ host: '127.0.0.1', port });
  let settled = false;
  const settle = (error) => {
    if (settled) return;
    settled = true;
    socket.destroy();
    if (error) rejectPromise(error);
    else resolvePromise();
  };
  socket.setTimeout(1_000, () => settle(new Error(`${label} port check timed out`)));
  socket.once('connect', () => settle(new Error(`${label} port ${port} is already in use`)));
  socket.once('error', (error) => {
    if (error.code === 'ECONNREFUSED') settle();
    else settle(new Error(`${label} port check failed (${error.code ?? 'unknown'})`));
  });
});

const startupErrorCategories = (output) => {
  const categories = new Set();
  for (const line of output.split('\n')) {
    if (/\b(?:EADDRINUSE|address already in use)\b/i.test(line)) categories.add('port_in_use');
    if (/inspector.{0,60}(?:unavailable|in use|not available)|(?:unavailable|in use).{0,60}inspector/i.test(line)) {
      categories.add('inspector_port_unavailable');
    }
    if (/binding.{0,60}(?:missing|not found|unbound)|(?:missing|not found|unbound).{0,60}binding/i.test(line)) {
      categories.add('binding_mismatch');
    }
    if (/(?:module|package|plugin).{0,60}(?:not found|could not resolve)|(?:not found|could not resolve).{0,60}(?:module|package|plugin)/i.test(line)) {
      categories.add('dependency_resolution_failed');
    }
    if (/\b(?:error|failed|failure)\b/i.test(line)) categories.add('startup_error');
  }
  return categories.size > 0 ? [...categories] : ['unclassified_startup_error'];
};

const proxyRequest = (incoming, outgoing, targetPort) => {
  const headers = targetPort === 8787 ? createApiProxyHeaders(incoming.headers) : { ...incoming.headers };
  const upstream = httpRequest({
    hostname: '127.0.0.1',
    port: targetPort,
    path: incoming.url,
    method: incoming.method,
    headers,
  }, (response) => {
    if (targetPort === 8787 && response.statusCode === 403 && incoming.url?.endsWith('/email-otp/send-verification-otp')) {
      process.stderr.write(`${JSON.stringify({
        event: 'local_api_origin_rejected',
        origin: headers.origin,
        host: headers.host,
        contentType: headers['content-type'],
        hasTurnstileToken: Boolean(headers['cf-turnstile-response']),
      })}\n`);
    }
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  upstream.on('error', () => {
    if (!outgoing.headersSent) outgoing.writeHead(502);
    outgoing.end();
  });
  incoming.pipe(upstream);
};

const run = async () => {
  const apiEnvironment = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  await Promise.all([
    assertPortAvailable(8787, 'Local API Worker'),
    assertPortAvailable(3000, 'Local dashboard Worker'),
  ]);
  execute('pnpm', [
    'exec', 'wrangler', 'd1', 'migrations', 'apply', 'djaveb-e2e-only', '--local',
    '--config', 'wrangler.e2e.jsonc', '--persist-to', persistencePath,
  ], apiRoot, apiEnvironment);
  const apiWorker = start('pnpm', [
    'exec', 'wrangler', 'dev', '--config', 'wrangler.e2e.jsonc', '--local', '--ip', '127.0.0.1',
    '--port', '8787', '--inspector-port', '0', '--persist-to', persistencePath,
  ], apiRoot, apiEnvironment, true);
  const dashboardEnvironment = {
    ...process.env,
    CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH: 'wrangler.e2e.jsonc',
    CLOUDFLARE_PERSIST_STATE: persistencePath,
    WRANGLER_SEND_METRICS: 'false',
  };
  const dashboardWorker = start('pnpm', ['exec', 'vite', 'dev', '--host', '127.0.0.1', '--port', '3000', '--strictPort'], dashboardRoot, dashboardEnvironment);
  await Promise.all([
    waitFor('http://127.0.0.1:8787/health', 'Local API Worker', apiWorker),
    waitFor('http://127.0.0.1:3000/login', 'Local dashboard Worker', dashboardWorker),
  ]);
  execute('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certificatePath,
    '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
  ], root);
  proxy = createHttpsServer({ key: await readFile(keyPath), cert: await readFile(certificatePath) }, (incoming, outgoing) => {
    if (incoming.url === '/__e2e/ready') {
      outgoing.writeHead(200, { 'content-type': 'text/plain' });
      outgoing.end('ready');
      return;
    }
    const targetPort = incoming.url?.startsWith('/api/') || incoming.url === '/__e2e/otp' ? 8787 : 3000;
    proxyRequest(incoming, outgoing, targetPort);
  });
  proxy.listen(3001, '127.0.0.1');
  readinessServer = createHttpServer((incoming, outgoing) => {
    outgoing.writeHead(incoming.url === '/ready' ? 200 : 404, { 'content-type': 'text/plain' });
    outgoing.end(incoming.url === '/ready' ? 'ready' : 'not found');
  });
  readinessServer.listen(3002, '127.0.0.1');
};

const shutdown = async (status) => {
  await stop();
  process.exit(status);
};

process.once('SIGINT', () => void shutdown(130));
process.once('SIGTERM', () => void shutdown(0));

try {
  await run();
} catch (error) {
  for (const child of processes) {
    const diagnostics = startupDiagnostics.get(child);
    if (!diagnostics || diagnostics.ready || diagnostics.output.length === 0) continue;
    const categories = startupErrorCategories(diagnostics.output);
    process.stderr.write(`[Local API Worker startup categories] ${categories.join(', ')}${diagnostics.truncated ? ' (output truncated)' : ''}\n`);
  }
  process.stderr.write(`${error instanceof Error ? error.message : 'Local E2E startup failed'}\n`);
  await stop();
  process.exitCode = 1;
}
