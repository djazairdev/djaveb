import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

type ShizukuIdentityProbeRowProps = Readonly<{
  setup: DeviceReadinessController;
  colors: SetupColors;
}>;

export const ShizukuIdentityProbeRow = ({ setup, colors }: ShizukuIdentityProbeRowProps) => {
  const result = setup.identityProbe;
  const prerequisitesReady = setup.readiness?.shizukuService === 'running' && setup.readiness.shizukuPermission === 'granted';
  const tone: ReadinessTone = setup.identityProbePending
    ? 'checking'
    : result?.status === 'verified' && result.cleanup === 'confirmed'
      ? 'success'
      : result?.status === 'identity_rejected' || result?.status === 'service_error' || result?.status === 'cleanup_failed' || result?.cleanup === 'failed'
        ? 'error'
        : result
          ? 'action'
          : 'muted';
  const statusKey = setup.identityProbePending
    ? 's02IdentityCleanupPending'
    : result?.status === 'verified' && result.cleanup === 'confirmed'
      ? 's02IdentityVerified'
      : result?.status === 'identity_rejected'
        ? 's02IdentityRejected'
        : result?.status === 'access_revoked' || result?.status === 'service_died'
          ? 's02IdentityAccessLost'
          : result?.status === 'cleanup_failed' || result?.cleanup === 'failed'
            ? 's02IdentityCleanupFailed'
            : result?.status === 'service_not_running' || result?.status === 'access_required'
              ? result.status === 'service_not_running' ? 's02NotRunning' : 's02NeedsAuthorization'
              : result?.status === 'service_error' || result?.status === 'timeout'
                ? 's02IdentityServiceError'
                : 's02IdentityNotChecked';
  const cleanupKey = result?.cleanup === 'confirmed'
    ? 's02IdentityCleanupConfirmed'
    : result?.cleanup === 'failed'
      ? 's02IdentityCleanupFailed'
      : 's02IdentityCleanupNotStarted';

  return (
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowIdentity')}
      status={setup.text(statusKey)}
      tone={tone}
    >
      <SetupDetail direction={setup.direction} text={setup.text('s02IdentityExplanation')} color={colors.secondary} />
      {result?.observedUid !== undefined ? (
        <SetupDetail direction={setup.direction} text={setup.text('s02ObservedUid', { uid: String(result.observedUid) })} color={colors.secondary} />
      ) : null}
      {result ? <SetupDetail direction={setup.direction} text={setup.text(cleanupKey)} color={colors.secondary} /> : null}
      <SetupActionButton
        label={setup.text('s02ActionCheckIdentity')}
        direction={setup.direction}
        disabled={!prerequisitesReady || setup.identityProbePending}
        onPress={() => void setup.verifyShizukuIdentity()}
      />
    </ReadinessRow>
  );
};
