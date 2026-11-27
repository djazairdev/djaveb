import { createFileRoute, redirect } from '@tanstack/react-router';
import { DashboardHome } from '../dashboard-home.mjs';
import { readDashboardSession } from '../server/session';

export const Route = createFileRoute('/login')({
  loader: async () => {
    const session = await readDashboardSession();
    if (session) throw redirect({ to: '/' });
    return null;
  },
  component: LoginRoute,
});

function LoginRoute() {
  return <DashboardHome initialSession={{ user: null, organizations: [], activeOrganizationId: null }} />;
}
