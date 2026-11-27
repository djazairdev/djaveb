import { createFileRoute, redirect } from '@tanstack/react-router';
import { DashboardHome } from '../dashboard-home.mjs';
import { readDashboardSession } from '../server/session';
import { readDashboardLocale } from '../server/locale';

const LoginRoute = () => {
  const { locale } = Route.useLoaderData();
  return <DashboardHome initialSession={{ user: null, organizations: [], activeOrganizationId: null }} initialLocale={locale} />;
};

export const Route = createFileRoute('/login')({
  loader: async () => {
    const [session, locale] = await Promise.all([readDashboardSession(), readDashboardLocale()]);
    if (session) throw redirect({ to: '/' });
    return { locale };
  },
  component: LoginRoute,
});
