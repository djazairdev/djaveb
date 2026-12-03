export const createApiProxyHeaders = (incomingHeaders) => ({
  ...incomingHeaders,
  host: '127.0.0.1:8788',
  'cf-connecting-ip': incomingHeaders['cf-connecting-ip'] ?? '127.0.0.1',
});
