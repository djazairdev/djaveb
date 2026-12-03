import { getDirection, translate } from '@djaveb/i18n';
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { readPublicLocale } from '../server/locale';
import '../styles.css';

const RootComponent = () => {
  const { locale } = Route.useLoaderData();
  return (
    <html lang={locale} dir={getDirection(locale)}>
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
};

export const Route = createRootRoute({
  loader: async () => ({ locale: await readPublicLocale() }),
  head: ({ loaderData }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: translate(loaderData?.locale ?? 'ar', 'appName') },
    ],
  }),
  component: RootComponent,
});
