import { createFileRoute } from '@tanstack/react-router';
import { DashboardHome } from '../dashboard-home.mjs';
import { requireDashboardSession } from '../server/session';
import { readDashboardLocale } from '../server/locale';

const DashboardRoute = () => {
  const { session, locale } = Route.useLoaderData();
  return <DashboardHome initialSession={session} initialLocale={locale} />;
};

export const Route = createFileRoute('/')({
  loader: async () => {
    const [session, locale] = await Promise.all([requireDashboardSession(), readDashboardLocale()]);
    return { session, locale };
  },
  component: DashboardRoute,
});
