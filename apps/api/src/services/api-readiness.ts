import { validatedAppOrigin } from '@djaveb/auth';
import { createLogger } from '@djaveb/observability';
import type { ApiBindings } from '../api-types.ts';

const logger = createLogger();

export const isApiRuntimeEnvironmentReady = (environment: ApiBindings): boolean => {
  try {
    validatedAppOrigin(environment.APP_ORIGIN);
    return Boolean(environment.DB && environment.BETTER_AUTH_SECRET && environment.BETTER_AUTH_SECRET.length >= 32);
  } catch {
    return false;
  }
};

export const checkApiReadiness = async (environment: ApiBindings): Promise<boolean> => {
  if (!isApiRuntimeEnvironmentReady(environment)) return false;
  try {
    const result = await environment.DB.prepare('SELECT 1 AS ready').first<{ ready: number }>();
    return result?.ready === 1;
  } catch (error) {
    logger.warn('api_readiness_check_failed', { name: error instanceof Error ? error.name : 'UnknownError' });
    return false;
  }
};
