import { createId } from '@djaveb/core';
import { hasMerchantPermission } from '@djaveb/auth/permissions';
import type { Order } from '@djaveb/domain/orders';
import { createOrderRecord } from '@djaveb/domain/orders/rules';
import {
  consumeOrderMutationLimit,
  insertSyntheticOrder,
  listDetailedOrders,
  listMaskedOrders,
} from '@djaveb/db/repositories';

type DetailedOrder = Omit<Awaited<ReturnType<typeof listDetailedOrders>>[number], 'totalMinor' | 'currency' | 'createdAt'> & {
  total: { amount_minor: number; currency: string };
  createdAt: number;
};

export type OrderListResult =
  | { kind: 'details'; orders: DetailedOrder[] }
  | { kind: 'masked'; orders: Array<{ id: string; reference: string; state: string; createdAt: number }> }
  | { kind: 'assigned'; orders: []; state: 'no_assigned_orders' }
  | { kind: 'forbidden' };

export const readOrders = async (database: D1Database, organizationId: string, role: string): Promise<OrderListResult> => {
  if (hasMerchantPermission(role, 'orders:read_details')) {
    const rows = await listDetailedOrders(database, organizationId);
    return { kind: 'details', orders: rows.map(({ totalMinor, currency, ...order }) => ({
      ...order,
      total: { amount_minor: totalMinor, currency },
      createdAt: order.createdAt.getTime(),
    })) };
  }
  if (hasMerchantPermission(role, 'orders:read_masked')) {
    const orders = await listMaskedOrders(database, organizationId);
    return { kind: 'masked', orders: orders.map((order) => ({
      ...order,
      reference: `••••${order.reference.slice(-4)}`,
      createdAt: order.createdAt.getTime(),
    })) };
  }
  if (hasMerchantPermission(role, 'orders:read_assigned')) return { kind: 'assigned', orders: [], state: 'no_assigned_orders' };
  return { kind: 'forbidden' };
};

export const canCreateOrders = (role: string): boolean => hasMerchantPermission(role, 'orders:create');

export type CreateOrderResult =
  | { kind: 'created'; order: Omit<NonNullable<Awaited<ReturnType<typeof insertSyntheticOrder>>>, 'totalMinor' | 'currency' | 'createdAt'> & { total: { amount_minor: number; currency: string }; createdAt: number } }
  | { kind: 'invalid' }
  | { kind: 'rate_limited' }
  | { kind: 'unavailable' }
  | { kind: 'duplicate' };

export const createSyntheticOrder = async (
  database: D1Database,
  organizationId: string,
  userId: string,
  input: unknown,
  now = Date.now(),
): Promise<CreateOrderResult> => {
  const parsed = createOrderRecord(input, createId('order'), now);
  if (!parsed.ok) return { kind: 'invalid' };
  if (!await consumeOrderMutationLimit(database, organizationId, userId, now)) return { kind: 'rate_limited' };

  const order: Order = parsed.value;
  try {
    const created = await insertSyntheticOrder(database, {
      id: order.id,
      organizationId,
      createdBy: userId,
      reference: order.reference,
      productName: order.productName,
      quantity: order.quantity,
      totalMinor: order.total.amount_minor,
      createdAt: new Date(order.createdAt),
    });
    if (!created) return { kind: 'duplicate' };
    const { totalMinor, currency, ...createdOrder } = created;
    return { kind: 'created', order: { ...createdOrder, total: { amount_minor: totalMinor, currency }, createdAt: createdOrder.createdAt.getTime() } };
  } catch {
    return { kind: 'unavailable' };
  }
};
