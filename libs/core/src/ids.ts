import { z } from 'zod';

export const UuidSchema = z.string().uuid();
export type Uuid = z.infer<typeof UuidSchema>;

export const createUuidFactory = (uuidSource: () => Promise<string>): (() => Promise<Uuid>) => async () =>
  UuidSchema.parse(await uuidSource());
