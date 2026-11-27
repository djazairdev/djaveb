// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from the per-request Better Auth and D1/Drizzle setup in
// djazairdev/founders.coffee libs/auth/src/auth.ts at
// 4b3613c9f86793ef9d5d3cf79715cea2158a6d04 (AGPL-3.0-only).
// License and provenance: licenses/third-party/founders-coffee/NOTICE.md.
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { emailOTP, organization } from 'better-auth/plugins';
import { memberAc, ownerAc } from 'better-auth/plugins/organization/access';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/organization/access';
import { drizzle } from 'drizzle-orm/d1';
import { buildSignInCodeEmail } from './email-code.ts';

import { authSchema } from '@djaveb/db/schema';

const merchantAccessControl = createAccessControl(defaultStatements);
const merchantAuthRoles = {
  owner: merchantAccessControl.newRole(ownerAc.statements),
  operations_manager: merchantAccessControl.newRole(memberAc.statements),
  operator: merchantAccessControl.newRole(memberAc.statements),
  viewer: merchantAccessControl.newRole(memberAc.statements),
  member: merchantAccessControl.newRole(memberAc.statements),
};

export interface EmailBinding {
  send(message: { from: string; to: string; subject: string; text: string; html: string }): Promise<{ messageId: string }>;
}

export interface AuthEnvironment {
  DB: D1Database;
  BETTER_AUTH_SECRET?: string;
  APP_ORIGIN?: string;
  EMAIL?: EmailBinding;
  AUTH_EMAIL_FROM?: string;
  AUTH_EMAIL_ALLOWED_RECIPIENTS?: string;
  AUTH_EMAIL_DAILY_LIMIT?: string;
}

export function isEmailRecipientAllowed(policy: string | undefined, email: string): boolean {
  const recipients = (policy ?? '').split(',').map((address) => address.trim().toLowerCase()).filter(Boolean);
  if (recipients.length === 1 && recipients[0] === '*') return true;
  if (recipients.length === 0 || recipients.includes('*')) return false;
  return recipients.includes(email.trim().toLowerCase());
}

export class AuthConfigurationError extends Error {
  constructor(message = 'Authentication is not configured') {
    super(message);
    this.name = 'AuthConfigurationError';
  }
}

export function validatedAppOrigin(value: string | undefined): string {
  if (!value) throw new AuthConfigurationError();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AuthConfigurationError();
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== value || parsed.username || parsed.password) {
    throw new AuthConfigurationError();
  }
  return parsed.origin;
}

export function createAuth(env: AuthEnvironment) {
  const appOrigin = validatedAppOrigin(env.APP_ORIGIN);
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new AuthConfigurationError();
  }

  // Bind D1 and Better Auth per request. A Worker module singleton would retain request-scoped
  // D1 state across invocations and can serialize unrelated requests behind one adapter instance.
  const db = drizzle(env.DB, { schema: authSchema });
  const organizationPlugin = organization({
    allowUserToCreateOrganization: true,
    organizationLimit: 1,
    creatorRole: 'owner',
    ac: merchantAccessControl,
    roles: merchantAuthRoles,
    teams: { enabled: false },
  });

  const disabledOrganizationPaths = Object.values(organizationPlugin.endpoints)
    .map((endpoint) => endpoint.path)
    .filter((path): path is string => typeof path === 'string')
    .filter((path) => ![
      '/organization/create',
      '/organization/list',
      '/organization/list-user-organizations',
      '/organization/set-active',
    ].includes(path));

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: authSchema,
    }),
    baseURL: `${appOrigin}/api/auth`,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [appOrigin],
    emailAndPassword: { enabled: false },
    disabledPaths: disabledOrganizationPaths,
    advanced: {
      useSecureCookies: true,
      defaultCookieAttributes: {
        path: '/',
        sameSite: 'lax',
        httpOnly: true,
        secure: true,
      },
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    logger: { disabled: true },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        storeOTP: 'hashed',
        resendStrategy: 'rotate',
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in' || !env.EMAIL || !env.AUTH_EMAIL_FROM ||
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.AUTH_EMAIL_FROM) ||
              !isEmailRecipientAllowed(env.AUTH_EMAIL_ALLOWED_RECIPIENTS, email)) {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'EMAIL_DELIVERY_UNAVAILABLE',
              message: 'Email sign-in is temporarily unavailable.',
            });
          }

          const dailyLimit = Number(env.AUTH_EMAIL_DAILY_LIMIT);
          if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'EMAIL_DELIVERY_UNAVAILABLE',
              message: 'Email sign-in is temporarily unavailable.',
            });
          }
          try {
            await env.EMAIL.send({
              from: env.AUTH_EMAIL_FROM,
              to: email.trim(),
              ...buildSignInCodeEmail(otp),
            });
          } catch {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'EMAIL_DELIVERY_UNAVAILABLE',
              message: 'Email sign-in is temporarily unavailable.',
            });
          }
        },
      }),
      organizationPlugin,
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
