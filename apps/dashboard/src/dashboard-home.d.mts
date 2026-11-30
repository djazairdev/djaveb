import type { ReactElement } from 'react';
import type { DashboardSession } from '@djaveb/api-client';
import type { Locale } from '@djaveb/i18n';

export declare function DashboardHome(props?: { initialSession?: {
  user: { id: string; name: string; email: string } | null;
  activeOrganizationId: string | null;
  organizations: Array<{ id: string; name: string; slug: string; role: string }>;
} | DashboardSession | null; initialLocale?: Locale }): ReactElement;
