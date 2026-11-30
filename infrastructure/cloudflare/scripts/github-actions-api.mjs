export const githubEndpoint = (apiUrl, pathname) => {
  const endpoint = new URL(apiUrl);
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}${pathname}`;
  return endpoint;
};

export const githubJson = async (url, token, fetchImpl = fetch, apiVersion = '2022-11-28') => {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': apiVersion,
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub API request failed with HTTP ${response.status}`);
  return response.json();
};

export const listGithubPages = async ({
  apiUrl,
  repository,
  token,
  pathname,
  arrayProperty,
  params = {},
  fetchImpl = fetch,
  apiVersion = '2022-11-28',
}) => {
  const values = [];
  let expectedCount;
  for (let page = 1; page <= 100; page += 1) {
    const url = githubEndpoint(apiUrl, pathname);
    for (const [key, value] of Object.entries({ ...params, per_page: '100', page: String(page) })) {
      url.searchParams.set(key, value);
    }
    const payload = await githubJson(url, token, fetchImpl, apiVersion);
    const pageValues = Array.isArray(payload) ? payload : payload?.[arrayProperty];
    if (!Array.isArray(pageValues)) throw new Error('GitHub paginated response is invalid');
    if (Number.isInteger(payload.total_count)) expectedCount = payload.total_count;
    values.push(...pageValues);
    if (pageValues.length < 100) {
      if (expectedCount !== undefined && values.length !== expectedCount) {
        throw new Error('GitHub paginated inventory is incomplete');
      }
      return values;
    }
  }
  throw new Error('GitHub paginated inventory exceeded the pagination safety limit');
};
