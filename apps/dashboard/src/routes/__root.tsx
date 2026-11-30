import { getDirection } from '@djaveb/i18n';
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { QueryProvider } from '../lib/QueryProvider.mjs';
import { readDashboardLocale } from '../server/locale';

const RootComponent = () => {
  const { locale } = Route.useLoaderData();
  return (
    <html lang={locale} dir={getDirection(locale)}>
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryProvider><Outlet /></QueryProvider>
        <Scripts />
      </body>
    </html>
  );
};

export const Route = createRootRoute({
  loader: async () => ({ locale: await readDashboardLocale() }),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Djaveb' },
    ],
  }),
  component: RootComponent,
});
