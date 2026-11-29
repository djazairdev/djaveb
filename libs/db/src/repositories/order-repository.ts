import { and, desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { member, organization, syntheticOrder } from '../schema.ts';

export interface NewSyntheticOrder {
  id: string;
  organizationId: string;
  createdBy: string;
  reference: string;
  productName: string;
  quantity: number;
  totalMinor: number;
  createdAt: Date;
}

export const listOrganizationMemberships = async (database: D1Database, userId: string) => {
  const db = drizzle(database);
  return db.select({
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    role: member.role,
  }).from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(organization.createdAt);
};

export const findOrganizationMembership = async (database: D1Database, organizationId: string, userId: string) => {
  const [membership] = await drizzle(database).select({
    organizationId: member.organizationId,
    role: member.role,
  }).from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
    .limit(1);
  return membership ?? null;
};

export const listDetailedOrders = async (database: D1Database, organizationId: string) => {
  const db = drizzle(database);
  return db.select({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    productName: syntheticOrder.productName,
    quantity: syntheticOrder.quantity,
    totalMinor: syntheticOrder.totalMinor,
    currency: syntheticOrder.currency,
    state: syntheticOrder.state,
    createdAt: syntheticOrder.createdAt,
  }).from(syntheticOrder)
    .where(eq(syntheticOrder.organizationId, organizationId))
    .orderBy(desc(syntheticOrder.createdAt), desc(syntheticOrder.id))
    .limit(100);
};

export const listMaskedOrders = async (database: D1Database, organizationId: string) => {
  const db = drizzle(database);
  return db.select({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    state: syntheticOrder.state,
    createdAt: syntheticOrder.createdAt,
  }).from(syntheticOrder)
    .where(eq(syntheticOrder.organizationId, organizationId))
    .orderBy(desc(syntheticOrder.createdAt), desc(syntheticOrder.id))
    .limit(100);
};

export const insertSyntheticOrder = async (database: D1Database, order: NewSyntheticOrder) => {
  const db = drizzle(database);
  const [created] = await db.insert(syntheticOrder).values({
    ...order,
    currency: 'DZD',
    state: 'NEW',
    updatedAt: order.createdAt,
  }).onConflictDoNothing({
    target: [syntheticOrder.organizationId, syntheticOrder.reference],
  }).returning({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    productName: syntheticOrder.productName,
    quantity: syntheticOrder.quantity,
    totalMinor: syntheticOrder.totalMinor,
    currency: syntheticOrder.currency,
    state: syntheticOrder.state,
    createdAt: syntheticOrder.createdAt,
  });
  return created ?? null;
};
