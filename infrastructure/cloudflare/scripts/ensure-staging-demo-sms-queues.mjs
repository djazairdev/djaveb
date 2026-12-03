import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const API_ROOT = 'https://api.cloudflare.com/client/v4';

const readJson = async (response, operation) => {
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true || !Array.isArray(payload.result)) {
    throw new Error(`Cloudflare Queue ${operation} failed with HTTP ${response.status}`);
  }
  return payload;
};

const listQueues = async (accountId, token, fetchImpl) => {
  const response = await fetchImpl(`${API_ROOT}/accounts/${encodeURIComponent(accountId)}/queues?per_page=100`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return readJson(response, 'list');
};

export const ensureStagingDemoSmsQueues = async ({ manifest, env = process.env, fetchImpl = fetch }) => {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!/^[a-f0-9]{32}$/i.test(accountId ?? '') || !token) throw new Error('Cloudflare Queue provisioning credentials are missing');
  if (manifest.resources.some((resource) => ['CALL_JOBS', 'CALL_JOBS_DLQ'].includes(resource.binding)
      && resource.status !== 'planned')) {
    throw new Error('Call-job Queue resources must remain planned behind D-19');
  }
  const resources = manifest.resources.filter((resource) =>
    resource.workerService === 'djaveb-api-staging'
      && ['DEMO_SMS_QUEUE', 'DEMO_SMS_DLQ'].includes(resource.binding)
      && resource.kind === (resource.binding === 'DEMO_SMS_QUEUE' ? 'queue_producer' : 'queue_dead_letter')
      && resource.status === 'enabled');
  if (resources.length !== 2 || new Set(resources.map((resource) => resource.name)).size !== 2
      || resources.some((resource) => !/^djaveb-demo-sms-staging(?:-dlq)?$/.test(resource.name ?? ''))) {
    throw new Error('Only the two manifest-approved demo SMS Queue names may be provisioned');
  }
  let existing = await listQueues(accountId, token, fetchImpl);
  const names = new Set(existing.result.map((queue) => queue.queue_name).filter((name) => typeof name === 'string'));
  for (const resource of resources) {
    if (names.has(resource.name)) continue;
    const response = await fetchImpl(`${API_ROOT}/accounts/${encodeURIComponent(accountId)}/queues`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ queue_name: resource.name }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true) {
      existing = await listQueues(accountId, token, fetchImpl);
      const found = existing.result.some((queue) => queue.queue_name === resource.name);
      if (!found) throw new Error(`Cloudflare Queue create failed for ${resource.name} with HTTP ${response.status}`);
    }
    names.add(resource.name);
  }
  existing = await listQueues(accountId, token, fetchImpl);
  const verified = new Set(existing.result.map((queue) => queue.queue_name).filter((name) => typeof name === 'string'));
  if (resources.some((resource) => !verified.has(resource.name))) throw new Error('Cloudflare Queue post-provision verification failed');
  return resources.map(({ name }) => name);
};

const main = async () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  const names = await ensureStagingDemoSmsQueues({ manifest });
  process.stdout.write(`Verified approved demo SMS Queues: ${names.join(', ')}\n`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`BLOCKED: ${error instanceof Error ? error.message : 'Queue provisioning failed'}\n`);
    process.exitCode = 1;
  }
}
