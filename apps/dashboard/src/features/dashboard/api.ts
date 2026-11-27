import { ApiClientError, createApiClient, type DashboardSession } from '@djaveb/api-client';
import type { CreateOrder } from '@djaveb/api-client';

const apiClient = createApiClient();

export type SessionState = DashboardSession | {
  user: null;
  activeOrganizationId: null;
  organizations: [];
};

export const readSession = async (): Promise<SessionState> => {
  try {
    return await apiClient.getSession();
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) {
      return { user: null, activeOrganizationId: null, organizations: [] };
    }
    throw error;
  }
};

export const listOrders = () => apiClient.listOrders();
export const listDevices = () => apiClient.listDevices();
export const listOutcomes = () => apiClient.listOutcomes();
export const listReviews = () => apiClient.listReviews();
export const getTurnstileConfig = () => apiClient.getTurnstileConfig();
export const sendSignInCode = (email: string, token: string) => apiClient.sendSignInCode(email, token);
export const verifySignInCode = (email: string, code: string) => apiClient.verifySignInCode(email, code);
export const createWorkspace = (name: string, slug: string) => apiClient.createWorkspace(name, slug);
export const setActiveWorkspace = (organizationId: string) => apiClient.setActiveWorkspace(organizationId);
export const signOut = () => apiClient.signOut();
export const createOrder = (order: CreateOrder) => apiClient.createOrder(order);
