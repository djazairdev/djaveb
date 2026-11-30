declare namespace Cloudflare {
  interface Env {
    API: { fetch(request: Request): Promise<Response> };
    API_ORIGIN?: string;
  }
}

declare module 'cloudflare:workers' {
  export const env: Cloudflare.Env;
}
