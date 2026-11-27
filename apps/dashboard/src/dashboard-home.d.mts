import type { ReactElement } from 'react';

export declare function DashboardHome(props?: { initialSession?: {
  user: { id: string; name: string; email: string } | null;
  activeOrganizationId: string | null;
  organizations: Array<{ id: string; name: string; slug: string; role: string }>;
} | null }): ReactElement;
