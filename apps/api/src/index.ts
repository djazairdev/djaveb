import { AuthConfigurationError, createAuth, isEmailRecipientAllowed, validatedAppOrigin, type Auth, type AuthEnvironment } from '@djaveb/auth';
import { consumeEmailOtpLimits } from '@djaveb/auth/otp-rate-limit';
import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { organization, member, syntheticOrder } from '@djaveb/db/schema';
import { and, desc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

type Bindings = AuthEnvironment;
type Variables = { auth: ReturnType<typeof createAuth> };
type AuthSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;
type SessionProvider = (env: Bindings, headers: Headers) => Promise<AuthSession | null>;

const orderInput = z.object({
  reference: z.string().trim().min(1).max(48),
  productName: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(99),
  totalMinor: z.number().int().min(0).max(100_000_000),
}).strict();

type ApiContext = Context<{ Bindings: Bindings; Variables: Variables }>;
const jsonError = (c: ApiContext, status: 400 | 401 | 403 | 409 | 429 | 503, code: string, message: string) =>
  c.json({ error: { code, message } }, status);

export function createApiApp(sessionProvider?: SessionProvider) {
const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

function authEnvironmentReady(env: Bindings): boolean {
  try {
    validatedAppOrigin(env.APP_ORIGIN);
    return !!env.DB && !!env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.length >= 32;
  } catch {
    return false;
  }
}

app.use('/api/*', async (c, next) => {
  if (!authEnvironmentReady(c.env)) {
    return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
  }

  if (c.req.path.startsWith('/api/auth/') && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    let appOrigin: string;
    try {
      appOrigin = validatedAppOrigin(c.env.APP_ORIGIN);
    } catch {
      return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'This action is temporarily unavailable.');
    }
    if (c.req.header('origin') !== appOrigin) {
      return jsonError(c, 403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.');
    }
  }

  if (c.req.path === '/api/auth/email-otp/send-verification-otp' && c.req.method === 'POST') {
    const allowedRecipients = (c.env.AUTH_EMAIL_ALLOWED_RECIPIENTS ?? '')
      .split(',').map((address) => address.trim().toLowerCase()).filter(Boolean);
    const recipientPolicyReady = (allowedRecipients.length === 1 && allowedRecipients[0] === '*')
      || (allowedRecipients.length > 0 && !allowedRecipients.includes('*'));
    const dailyEmailLimit = Number(c.env.AUTH_EMAIL_DAILY_LIMIT);
    if (!c.env.EMAIL || !c.env.AUTH_EMAIL_FROM || !recipientPolicyReady ||
        !Number.isSafeInteger(dailyEmailLimit) || dailyEmailLimit < 1) {
      return jsonError(c, 503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email sign-in is temporarily unavailable.');
    }
    let body: unknown;
    try {
      body = await c.req.raw.clone().json();
    } catch {
      return jsonError(c, 400, 'INVALID_INPUT', 'Enter a valid email address.');
    }
    if (typeof body !== 'object' || body === null || !('type' in body) || body.type !== 'sign-in') {
      return jsonError(c, 400, 'OTP_TYPE_NOT_OFFERED', 'Only sign-in codes are available.');
    }
    if (!('email' in body) || typeof body.email !== 'string' || !body.email.trim()) {
      return jsonError(c, 400, 'INVALID_INPUT', 'Enter a valid email address.');
    }
    const email = body.email.trim();
    if (!z.string().email().safeParse(email).success) {
      return jsonError(c, 400, 'INVALID_INPUT', 'Enter a valid email address.');
    }
    if (!isEmailRecipientAllowed(c.env.AUTH_EMAIL_ALLOWED_RECIPIENTS, email)) {
      return jsonError(c, 403, 'EMAIL_RECIPIENT_NOT_ALLOWED', 'This email address is not allowed for sign-in.');
    }
    const result = await consumeEmailOtpLimits(
      c.env.DB,
      c.env.BETTER_AUTH_SECRET!,
      email,
      c.req.header('cf-connecting-ip') ?? null,
      dailyEmailLimit,
    );
    if (result === 'missing_edge_ip') {
      return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
    }
    if (result === 'rate_limited') {
      return jsonError(c, 429, 'RATE_LIMITED', 'Too many code requests. Try again later.');
    }
  }

  if (c.req.path.startsWith('/api/v1/') && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    let appOrigin: string;
    try {
      appOrigin = validatedAppOrigin(c.env.APP_ORIGIN);
    } catch {
      return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'This action is temporarily unavailable.');
    }
    if (c.req.header('origin') !== appOrigin) {
      return jsonError(c, 403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.');
    }
  }

  if (c.req.path.startsWith('/api/auth/')) {
    try {
      c.set('auth', createAuth(c.env));
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
      }
      throw error;
    }
  }
  await next();
});

app.all('/api/auth/*', async (c) => c.get('auth').handler(c.req.raw));

async function sessionFor(c: ApiContext) {
  try {
    const session = sessionProvider
      ? await sessionProvider(c.env, c.req.raw.headers)
      : await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
    return { configured: true as const, session };
  } catch (error) {
    if (error instanceof AuthConfigurationError) return { configured: false as const, session: null };
    throw error;
  }
}

app.get('/api/v1/session', async (c) => {
  const session = await sessionFor(c);
  if (!session.configured) return jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
  if (!session.session?.user) return jsonError(c, 401, 'UNAUTHENTICATED', 'Sign in to continue.');

  const db = drizzle(c.env.DB);
  const memberships = await db.select({
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    role: sql<string>`case when ${member.role} = 'member' then 'viewer' else ${member.role} end`,
  }).from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, session.session.user.id))
    .orderBy(organization.createdAt);

  return c.json({
    user: { id: session.session.user.id, name: session.session.user.name, email: session.session.user.email },
    activeOrganizationId: session.session.session.activeOrganizationId ?? null,
    organizations: memberships,
  });
});

async function requireActiveMembership(c: ApiContext) {
  const session = await sessionFor(c);
  if (!session.configured) return { error: jsonError(c, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.') } as const;
  if (!session.session?.user) return { error: jsonError(c, 401, 'UNAUTHENTICATED', 'Sign in to continue.') } as const;
  const organizationId = session.session.session.activeOrganizationId;
  if (!organizationId) return { error: jsonError(c, 403, 'ORGANIZATION_REQUIRED', 'Choose or create a workspace first.') } as const;

  const db = drizzle(c.env.DB);
  const [membership] = await db.select({
    organizationId: member.organizationId,
    role: member.role,
  }).from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, session.session.user.id)))
    .limit(1);
  if (!membership) return { error: jsonError(c, 403, 'FORBIDDEN', 'You do not have access to this workspace.') } as const;
  return { session: session.session, membership, db } as const;
}

app.get('/api/v1/orders', async (c) => {
  const access = await requireActiveMembership(c);
  if ('error' in access) return access.error;
  if (hasMerchantPermission(access.membership.role, 'orders:read_details')) {
  const rows = await access.db.select({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    productName: syntheticOrder.productName,
    quantity: syntheticOrder.quantity,
    totalMinor: syntheticOrder.totalMinor,
    currency: syntheticOrder.currency,
    state: syntheticOrder.state,
    createdAt: syntheticOrder.createdAt,
  }).from(syntheticOrder)
    .where(eq(syntheticOrder.organizationId, access.membership.organizationId))
    .orderBy(desc(syntheticOrder.createdAt), desc(syntheticOrder.id))
    .limit(100);
    return c.json({ orders: rows, view: 'details' });
  }
  if (hasMerchantPermission(access.membership.role, 'orders:read_masked')) {
    const rows = await access.db.select({
      id: syntheticOrder.id,
      reference: syntheticOrder.reference,
      state: syntheticOrder.state,
      createdAt: syntheticOrder.createdAt,
    }).from(syntheticOrder)
      .where(eq(syntheticOrder.organizationId, access.membership.organizationId))
      .orderBy(desc(syntheticOrder.createdAt), desc(syntheticOrder.id))
      .limit(100);
    return c.json({
      orders: rows.map((row) => ({ ...row, reference: `••••${row.reference.slice(-4)}` })),
      view: 'masked',
    });
  }
  if (hasMerchantPermission(access.membership.role, 'orders:read_assigned')) {
    // This task has no assignment data model; never substitute all tenant orders for assigned work.
    return c.json({ orders: [], view: 'assigned', state: 'no_assigned_orders' });
  }
  return jsonError(c, 403, 'FORBIDDEN', 'Your workspace role cannot read orders.');
});

app.post('/api/v1/orders', async (c) => {
  const access = await requireActiveMembership(c);
  if ('error' in access) return access.error;
  if (!hasMerchantPermission(access.membership.role, 'orders:create')) {
    return jsonError(c, 403, 'FORBIDDEN', 'Your workspace role cannot create orders.');
  }
  let body: unknown;
  try {
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) {
      return jsonError(c, 400, 'INVALID_INPUT', 'Submit order details as JSON.');
    }
    const reader = c.req.raw.clone().body?.getReader();
    if (!reader) return jsonError(c, 400, 'INVALID_INPUT', 'Submit order details as JSON.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8_192) {
        await reader.cancel();
        return jsonError(c, 400, 'INVALID_INPUT', 'Order details are too large.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return jsonError(c, 400, 'INVALID_INPUT', 'Enter valid order details.');
  }
  const parsed = orderInput.safeParse(body);
  if (!parsed.success) return jsonError(c, 400, 'INVALID_INPUT', 'Check the synthetic order details.');

  const id = crypto.randomUUID();
  try {
    await access.db.insert(syntheticOrder).values({
      id,
      organizationId: access.membership.organizationId,
      createdBy: access.session.user.id,
      ...parsed.data,
      currency: 'DZD',
      state: 'NEW',
      createdAt: new Date(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('synthetic_order.organization_id, synthetic_order.reference')) {
      return jsonError(c, 409, 'REFERENCE_EXISTS', 'That reference already exists in this workspace.');
    }
    return jsonError(c, 503, 'ORDER_UNAVAILABLE', 'The order could not be saved.');
  }

  const [order] = await access.db.select({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    productName: syntheticOrder.productName,
    quantity: syntheticOrder.quantity,
    totalMinor: syntheticOrder.totalMinor,
    currency: syntheticOrder.currency,
    state: syntheticOrder.state,
    createdAt: syntheticOrder.createdAt,
  }).from(syntheticOrder)
    .where(and(eq(syntheticOrder.id, id), eq(syntheticOrder.organizationId, access.membership.organizationId)))
    .limit(1);
  if (!order) return jsonError(c, 503, 'ORDER_UNAVAILABLE', 'The order could not be saved.');
  return c.json({ order }, 201);
});

app.get('/api/v1/devices', async (c) => {
  const access = await requireActiveMembership(c);
  if ('error' in access) return access.error;
  if (!hasMerchantPermission(access.membership.role, 'devices:read_status')) {
    return jsonError(c, 403, 'FORBIDDEN', 'Your workspace role cannot read device status.');
  }
  return c.json({ devices: [], state: 'not_enrolled' });
});

app.get('/api/v1/outcomes', async (c) => {
  const access = await requireActiveMembership(c);
  if ('error' in access) return access.error;
  if (!hasMerchantPermission(access.membership.role, 'outcomes:read')) {
    return jsonError(c, 403, 'FORBIDDEN', 'Your workspace role cannot read outcomes.');
  }
  return c.json({ outcomes: [], state: 'no_calls_yet' });
});

app.get('/api/v1/reviews', async (c) => {
  const access = await requireActiveMembership(c);
  if ('error' in access) return access.error;
  if (!hasMerchantPermission(access.membership.role, 'reviews:read')) {
    return jsonError(c, 403, 'FORBIDDEN', 'Your workspace role cannot read reviews.');
  }
  return c.json({ reviews: [], state: 'no_calls_yet' });
});

app.get('/health', (c) => c.json({ status: 'ok' }));
app.get('/api/health', (c) => c.json({ status: 'ok' }));

app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404));

app.onError((error, c) => {
  // Never serialize database/auth exceptions: they may contain bound values or internal paths.
  console.error(JSON.stringify({ event: 'api_request_failed', name: error.name }));
  return c.json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, 500);
});

return app;
}

export default createApiApp();
