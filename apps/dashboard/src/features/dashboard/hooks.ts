import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createOrder,
  createWorkspace,
  getTurnstileConfig,
  listDevices,
  listOrders,
  listOutcomes,
  listReviews,
  readSession,
  sendSignInCode,
  setActiveWorkspace,
  signOut,
  verifySignInCode,
  type SessionState,
} from './api.ts';
import type { CreateOrder } from '@djaveb/api-client';

const sessionKey = ['dashboard', 'session'] as const;
const orderKey = ['dashboard', 'orders'] as const;
const staleTime = 30_000;
const canFetchOnClient = typeof window !== 'undefined';

export const useDashboardSession = (initialSession: SessionState | undefined) => useQuery({
  queryKey: sessionKey,
  queryFn: readSession,
  initialData: initialSession,
  enabled: typeof window !== 'undefined',
  staleTime: initialSession?.user ? staleTime : 0,
});

export const useTurnstileConfig = (isEnabled: boolean) => useQuery({
  queryKey: ['dashboard', 'turnstile-config'],
  queryFn: getTurnstileConfig,
  enabled: canFetchOnClient && isEnabled,
  staleTime,
  retry: false,
});

export const useDashboardOrders = (organizationId: string | null, isEnabled: boolean) => useQuery({
  queryKey: [...orderKey, organizationId],
  queryFn: listOrders,
  enabled: canFetchOnClient && Boolean(organizationId) && isEnabled,
  staleTime,
});

export const useDashboardDevices = (organizationId: string | null, isEnabled: boolean) => useQuery({
  queryKey: ['dashboard', 'devices', organizationId],
  queryFn: listDevices,
  enabled: canFetchOnClient && Boolean(organizationId) && isEnabled,
  staleTime,
});

export const useDashboardOutcomes = (organizationId: string | null, isEnabled: boolean) => useQuery({
  queryKey: ['dashboard', 'outcomes', organizationId],
  queryFn: listOutcomes,
  enabled: canFetchOnClient && Boolean(organizationId) && isEnabled,
  staleTime,
});

export const useDashboardReviews = (organizationId: string | null, isEnabled: boolean) => useQuery({
  queryKey: ['dashboard', 'reviews', organizationId],
  queryFn: listReviews,
  enabled: canFetchOnClient && Boolean(organizationId) && isEnabled,
  staleTime,
});

export const useSendSignInCode = () => useMutation({ mutationFn: ({ email, token }: { email: string; token: string }) => sendSignInCode(email, token) });

export const useVerifySignInCode = () => {
  return useMutation({
    mutationFn: ({ email, code }: { email: string; code: string }) => verifySignInCode(email, code),
  });
};

export const useCreateWorkspace = () => useMutation({
  mutationFn: ({ name, slug }: { name: string; slug: string }) => createWorkspace(name, slug),
});

export const useSetActiveWorkspace = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setActiveWorkspace,
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: orderKey });
      queryClient.removeQueries({ queryKey: ['dashboard', 'devices'] });
      queryClient.removeQueries({ queryKey: ['dashboard', 'outcomes'] });
      queryClient.removeQueries({ queryKey: ['dashboard', 'reviews'] });
      await queryClient.invalidateQueries({ queryKey: sessionKey });
    },
  });
};

export const useSignOut = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: signOut,
    onSuccess: () => queryClient.clear(),
  });
};

export const useCreateOrder = (organizationId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: CreateOrder) => createOrder(order),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...orderKey, organizationId] }),
  });
};
