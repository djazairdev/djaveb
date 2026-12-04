import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const PAGE_SIZE = 1000;
const MAX_PAGES = 100;
const STAGING_HOSTNAME = 'staging.ksarjs.com';

const fail = (message) => {
  throw new Error(`Cloudflare staging ingress preflight failed: ${message}`);
};

const getJson = async ({ fetchImpl, apiToken, path }) => {
  let response;
  try {
    response = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      method: 'GET',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    fail('Access applications could not be read');
  }

  let body;
  try {
    body = await response.json();
  } catch {
    fail('Access applications returned an invalid response');
  }
  if (!response.ok || body?.success !== true) fail(`Access applications could not be read (HTTP ${response.status})`);
  return body;
};

const listAllApplications = async ({ fetchImpl, apiToken, accountId }) => {
  const applications = [];
  const basePath = `/accounts/${encodeURIComponent(accountId)}/access/apps`;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await getJson({ fetchImpl, apiToken, path: `${basePath}?page=${page}&per_page=${PAGE_SIZE}` });
    if (!Array.isArray(body.result)) fail('Access applications returned an invalid list');
    applications.push(...body.result);
    const totalPages = body.result_info?.total_pages;
    if (Number.isInteger(totalPages)) {
      if (page >= totalPages) return applications;
    } else if (body.result.length < PAGE_SIZE) {
      return applications;
    }
  }
  fail('Access applications exceeded the pagination safety limit');
};

const globMatches = (pattern, value) => {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${escaped}$`, 'i').test(value);
};

const destinationHost = (value) => {
  if (typeof value !== 'string' || value.length === 0) return null;
  const withoutScheme = value.replace(/^[a-z][a-z\d+.-]*:\/\//i, '');
  const host = withoutScheme.split(/[/?#]/, 1)[0]?.trim().replace(/:\d+$/, '').replace(/\.$/, '');
  return host && !host.includes('@') ? host.toLowerCase() : null;
};

const destinationPatterns = (application) => {
  const values = [application.domain];
  if (Array.isArray(application.self_hosted_domains)) values.push(...application.self_hosted_domains);
  if (Array.isArray(application.destinations)) {
    for (const destination of application.destinations) {
      if (typeof destination === 'string') values.push(destination);
      else if (destination && typeof destination === 'object') {
        values.push(destination.uri, destination.domain, destination.public?.uri, destination.public?.domain);
      }
    }
  }
  return values.map(destinationHost).filter(Boolean);
};

export const verifyStagingPublicIngress = async ({
  accountId,
  apiToken,
  hostname,
  fetchImpl = fetch,
}) => {
  if (!ACCOUNT_ID.test(accountId ?? '')) fail('the staging account ID is missing or invalid');
  if (typeof apiToken !== 'string' || apiToken.trim().length === 0) fail('the Cloudflare read token is missing');
  if (hostname !== STAGING_HOSTNAME) fail('the staging hostname does not match the approved hostname');

  const applications = await listAllApplications({ fetchImpl, apiToken, accountId });
  const coveringApplications = applications.filter((application) =>
    destinationPatterns(application).some((pattern) => globMatches(pattern, hostname)));
  if (coveringApplications.length > 0) fail('one or more Access applications cover the staging hostname');
  return { verified: true, applicationCount: applications.length };
};

const main = async () => {
  const result = await verifyStagingPublicIngress({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    hostname: process.env.STAGING_HOSTNAME,
  });
  process.stdout.write(`No Cloudflare Access application covers ${STAGING_HOSTNAME} (${result.applicationCount} applications checked).\n`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  });
}
