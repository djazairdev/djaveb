import { resolveLocale, type Locale } from '@djaveb/i18n';
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';

const cookieValue = (header: string | null, name: string): string | undefined => {
  const entry = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return undefined;
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return undefined;
  }
};

export const readDashboardLocale = createServerFn({ method: 'GET' }).handler((): Locale => {
  const cookie = getRequest().headers.get('cookie');
  return resolveLocale(cookieValue(cookie, 'djaveb.locale'), cookieValue(cookie, 'djaveb.market-default') ?? 'ar');
});
