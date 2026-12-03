import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';
import { ShizukuCapabilityReport } from './ShizukuCapabilityReport';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';
import { getIdentityProbeCleanupKey, getIdentityProbeStatusKey } from '../identity-probe-status';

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
      : result?.status === 'identity_rejected' || result?.status === 'service_error' || result?.status === 'service_start_failed' || result?.status === 'cleanup_failed' || result?.cleanup === 'failed'
        ? 'error'
        : result
          ? 'action'
          : 'muted';
  const statusKey = getIdentityProbeStatusKey(result, setup.identityProbePending);
  const cleanupKey = getIdentityProbeCleanupKey(result?.cleanup ?? null);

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
      {result ? <ShizukuCapabilityReport result={result} setup={setup} colors={colors} /> : null}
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
