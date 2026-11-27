declare namespace Cloudflare {
  interface Env {
    API: { fetch(request: Request): Promise<Response> };
  }
}

declare module 'cloudflare:workers' {
  export const env: Cloudflare.Env;
}
