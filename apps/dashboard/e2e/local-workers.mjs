import { spawn, spawnSync } from 'node:child_process';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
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
let proxy;
let readinessServer;
let stopPromise;

const execute = (command, args, cwd, environment = process.env) => {
  const result = spawnSync(command, args, { cwd, env: environment, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
};

const start = (command, args, cwd, environment = process.env, suppressEmailOutput = false) => {
  const child = spawn(command, args, {
    cwd,
    env: environment,
    detached: true,
    stdio: suppressEmailOutput ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  processes.push(child);
  child.once('error', (error) => {
    const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : undefined;
    const name = /^[A-Za-z][A-Za-z0-9]*Error$/.test(error.name) ? error.name : 'Error';
    processErrors.set(child, { code, name });
    process.exitCode = 1;
  });
  if (suppressEmailOutput) {
    createInterface({ input: child.stdout }).on('line', () => undefined);
    createInterface({ input: child.stderr }).on('line', () => undefined);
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
      if (response.ok) return;
      lastFailure = `HTTP ${response.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.name : 'unknown error';
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 400));
  }
  throw new Error(`${label} did not become ready (${lastFailure})`);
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
  execute('pnpm', [
    'exec', 'wrangler', 'd1', 'migrations', 'apply', 'djaveb-e2e-only', '--local',
    '--config', 'wrangler.e2e.jsonc', '--persist-to', persistencePath,
  ], apiRoot, apiEnvironment);
  const apiWorker = start('pnpm', [
    'exec', 'wrangler', 'dev', '--config', 'wrangler.e2e.jsonc', '--local', '--ip', '127.0.0.1',
    '--port', '8787', '--persist-to', persistencePath,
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
  process.stderr.write(`${error instanceof Error ? error.message : 'Local E2E startup failed'}\n`);
  await stop();
  process.exitCode = 1;
}
