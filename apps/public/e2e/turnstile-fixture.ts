import type { Page } from '@playwright/test';

export const installLocalTurnstile = async (page: Page) => page.addInitScript(() => {
  const widgets = new Map<string, { callback: (token: string) => void }>();
  window.turnstile = {
    render: (_container, options) => {
      const id = crypto.randomUUID();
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
