import type { Page } from '@playwright/test';

const turnstileChallengeHostname = 'challenges.cloudflare.com';

export const isCloudflareTurnstileChallengeUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    return hostname === turnstileChallengeHostname || hostname.endsWith(`.${turnstileChallengeHostname}`);
  } catch {
    return false;
  }
};

export const installLocalTurnstile = async (page: Page) => page.addInitScript(() => {
  const widgets = new Map<string, { callback: (token: string) => void }>();
  window.turnstile = {
    render: (container, options) => {
      const id = crypto.randomUUID();
      container.setAttribute('data-e2e-action', options.action);
      widgets.set(id, { callback: options.callback });
      queueMicrotask(() => options.callback(`local-e2e-demo-turnstile-${crypto.randomUUID()}`));
      return id;
    },
    reset: (id) => {
      const widget = widgets.get(id);
      if (widget) queueMicrotask(() => widget.callback(`local-e2e-demo-turnstile-${crypto.randomUUID()}`));
    },
    remove: (id) => { widgets.delete(id); },
  };
});
