import { IdentifierSchema, MoneySchema } from '@djaveb/core';
import { z } from 'zod';

export const OrderStateSchema = z.enum(['NEW', 'CONFIRMED', 'CANCELLED']);
export const SyntheticOrderMoneySchema = MoneySchema.refine(
  (money) => money.currency === 'DZD' && money.amount_minor >= 0 && money.amount_minor <= 100_000_000,
);

export const CreateOrderSchema = z.object({
  reference: z.string().trim().min(1).max(48),
  productName: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(99),
  total: SyntheticOrderMoneySchema,
}).strict();

export const OrderSchema = CreateOrderSchema.extend({
  id: IdentifierSchema,
  state: OrderStateSchema,
  createdAt: z.number().int().nonnegative(),
}).strict();

export type CreateOrder = z.infer<typeof CreateOrderSchema>;
export type Order = z.infer<typeof OrderSchema>;
