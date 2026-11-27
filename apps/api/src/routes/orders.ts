import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { Hono } from 'hono';
import { canCreateOrders, createSyntheticOrder, readOrders } from '../services/order-service.ts';
import { requireTenantAccess } from '../services/tenant-access.ts';
import type { ApiBindings, ApiVariables, SessionProvider } from '../api-types.ts';
import { jsonError } from '../api-types.ts';

const maxBodyBytes = 8_192;

const readJsonBody = async (request: Request): Promise<unknown | null> => {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
  const reader = request.clone().body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
};

export const createOrderRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/orders', async (context) => {
    const access = await requireTenantAccess(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!hasMerchantPermission(access.role, 'orders:read_details') &&
        !hasMerchantPermission(access.role, 'orders:read_masked') &&
        !hasMerchantPermission(access.role, 'orders:read_assigned')) {
      return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot read orders.');
    }
    const result = await readOrders(context.env.DB, access.organizationId, access.role);
    if (result.kind === 'forbidden') return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot read orders.');
    if (result.kind === 'assigned') return context.json(result);
    return context.json({ orders: result.orders, view: result.kind });
  });

  routes.post('/orders', async (context) => {
    const access = await requireTenantAccess(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!canCreateOrders(access.role)) {
      return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot create orders.');
    }
    const input = await readJsonBody(context.req.raw);
    if (input === null) return jsonError(context, 400, 'INVALID_INPUT', 'Enter valid order details.');
    const result = await createSyntheticOrder(
      context.env.DB,
      access.organizationId,
      access.session.user.id,
      input,
    );
    if (result.kind === 'invalid') return jsonError(context, 400, 'INVALID_INPUT', 'Check the synthetic order details.');
    if (result.kind === 'rate_limited') return jsonError(context, 429, 'RATE_LIMITED', 'Too many order changes. Try again later.');
    if (result.kind === 'duplicate') return jsonError(context, 409, 'REFERENCE_EXISTS', 'That reference already exists in this workspace.');
    if (result.kind === 'unavailable') return jsonError(context, 503, 'ORDER_UNAVAILABLE', 'The order could not be saved.');
    return context.json({ order: result.order }, 201);
  });

  return routes;
};
