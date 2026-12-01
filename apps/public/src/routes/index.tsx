import { createFileRoute } from '@tanstack/react-router';
import { LandingPage } from '../features/public/components/LandingPage';
import { readPublicLocale } from '../server/locale';

const LandingRoute = () => {
  const { locale } = Route.useLoaderData();
  return <LandingPage locale={locale} />;
};

export const Route = createFileRoute('/')({
  loader: async () => ({ locale: await readPublicLocale() }),
  component: LandingRoute,
});
