import { createFileRoute } from '@tanstack/react-router';
import { DashboardHome } from '../dashboard-home.mjs';
import { requireDashboardSession } from '../server/session';

export const Route = createFileRoute('/')({
  loader: () => requireDashboardSession(),
  component: DashboardRoute,
});

function DashboardRoute() {
  const initialSession = Route.useLoaderData();
  return <DashboardHome initialSession={initialSession} />;
}
