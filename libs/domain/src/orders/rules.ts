import { CreateOrderSchema, OrderSchema, type CreateOrder, type Order } from './schema.ts';

export type DomainFailure = {
  code: 'VALIDATION_FAILED' | 'INVALID_ORDER_ID' | 'INVALID_TIMESTAMP';
  message: string;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: DomainFailure };

export const validateOrderInput = (input: unknown): Result<CreateOrder> => {
  const parsed = CreateOrderSchema.safeParse(input);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: { code: 'VALIDATION_FAILED', message: 'Order input is invalid.' } };
};

export const createOrderRecord = (
  input: unknown,
  id: string,
  createdAt: number,
): Result<Order> => {
  const validInput = validateOrderInput(input);
  if (!validInput.ok) return validInput;
  const parsed = OrderSchema.safeParse({ ...validInput.value, id, createdAt, state: 'NEW' });
  if (!parsed.success) {
    const code = id.trim().length === 0 ? 'INVALID_ORDER_ID' : 'INVALID_TIMESTAMP';
    return { ok: false, error: { code, message: 'Order metadata is invalid.' } };
  }
  return { ok: true, value: parsed.data };
};
