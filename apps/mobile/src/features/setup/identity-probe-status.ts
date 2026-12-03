import type { MessageKey } from '@djaveb/i18n';
import type { ShizukuIdentityProbeResult } from '../../../modules/djaveb-bridge';

export const getIdentityProbeStatusKey = (
  result: ShizukuIdentityProbeResult | null,
  isPending: boolean,
): MessageKey => {
  if (isPending) return 's02IdentityCleanupPending';
  if (result?.status === 'verified' && result.cleanup === 'confirmed') return 's02IdentityVerified';
  if (result?.status === 'identity_rejected') return 's02IdentityRejected';
  if (result?.status === 'access_revoked' || result?.status === 'service_died') return 's02IdentityAccessLost';
  if (result?.status === 'service_start_failed') return 's02IdentityServiceStartFailed';
  if (result?.status === 'cleanup_failed' || result?.cleanup === 'failed') return 's02IdentityCleanupFailed';
  if (result?.status === 'service_not_running') return 's02NotRunning';
  if (result?.status === 'access_required') return 's02NeedsAuthorization';
  if (result?.status === 'service_error' || result?.status === 'timeout') return 's02IdentityServiceError';
  return 's02IdentityNotChecked';
};

export const getIdentityProbeCleanupKey = (cleanup: ShizukuIdentityProbeResult['cleanup'] | null): MessageKey => {
  if (cleanup === 'confirmed') return 's02IdentityCleanupConfirmed';
  if (cleanup === 'failed') return 's02IdentityCleanupFailed';
  return 's02IdentityCleanupNotStarted';
};
