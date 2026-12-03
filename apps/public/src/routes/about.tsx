import { createFileRoute } from '@tanstack/react-router';
import { AboutPage } from '../features/public/components/AboutPage';
import { readPublicLocale } from '../server/locale';

const AboutRoute = () => {
  const { locale } = Route.useLoaderData();
  return <AboutPage locale={locale} />;
};

export const Route = createFileRoute('/about')({
  loader: async () => ({ locale: await readPublicLocale() }),
  component: AboutRoute,
});
