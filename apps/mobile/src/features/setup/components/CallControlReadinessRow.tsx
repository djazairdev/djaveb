import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupDetail } from './SetupDetail';
import { callAttemptStateCopyKey, callControlReadinessCopyKey } from './call-control-readiness-copy';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

type CallControlReadinessRowProps = Readonly<{
  setup: DeviceReadinessController;
  colors: SetupColors;
}>;

export const CallControlReadinessRow = ({ setup, colors }: CallControlReadinessRowProps) => {
  const readiness = setup.callControlReadiness;
  const isReady = readiness?.canStartApprovedAttempt === true;
  const tone: ReadinessTone = setup.nativeCheckState === 'checking' || !readiness
    ? 'checking'
    : !readiness.roleAvailable
      ? 'error'
      : isReady
        ? 'success'
        : 'action';
  const status = setup.nativeCheckState === 'checking' || !readiness
    ? setup.text('s02CallControlChecking')
    : !readiness.roleAvailable
      ? setup.text('s02CallControlUnavailable')
      : setup.text(isReady ? 's02CallControlReady' : 's02CallControlNeedsSetup');
  const roleState = setup.text(readiness?.roleHeld ? 's02CallRoleHeld' : 's02CallRoleNotHeld');
  const permissionState = setup.text(readiness?.callPermission === 'granted' ? 's02PreflightGranted' : 's02PreflightDenied');
  const serviceState = setup.text(readiness?.inCallServiceDeclared ? 's02PreflightAvailable' : 's02PreflightUnavailable');
  const notificationState = setup.text(readiness?.notificationsEnabled ? 's02NotificationEnabled' : 's02NotificationDisabled');
  const fullScreenState = setup.text(readiness?.fullScreenCallUi ? 's02PreflightAvailable' : 's02PreflightUnavailable');
  const accountState = setup.text(readiness?.selectedCarrierApproved && readiness.selectedAccountMatch === 'matched' ? 's02CallAccountMatched' : 's02CallAccountMismatch');
  const callState = setup.text(readiness?.callState === 'idle' ? 's02CallStateIdle' : readiness?.callState === 'in_call' ? 's02CallStateInCall' : 's02CallStateUnknown');
  const serviceBinding = setup.text(readiness?.inCallServiceBound ? 's02CallServiceBound' : 's02CallServiceUnbound');
  const attemptState = setup.text(callAttemptStateCopyKey(readiness?.attemptState ?? 'unused'));
  const selectedSlot = readiness?.selectedSimSlot !== undefined && readiness.selectedSimSlot >= 0
    ? new Intl.NumberFormat(setup.locale).format(readiness.selectedSimSlot + 1)
    : setup.text('s02Unknown');
  const blockingReason = readiness && !readiness.canStartApprovedAttempt
    ? setup.text(callControlReadinessCopyKey(readiness.blockingReason))
    : null;

  return (
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowCallControl')}
      status={status}
      tone={tone}
      actionLabel={setup.text('s02ActionConfigureCallControl')}
      onAction={() => void setup.openCallControlConsent()}
      actionDisabled={setup.permissionActionState === 'checking'}
    >
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlRole', { state: roleState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlPermission', { state: permissionState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallServiceDeclaration', { state: serviceState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlNotifications', { state: notificationState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlFullScreen', { state: fullScreenState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlSelectedSim', { state: accountState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallApprovedSlot', { slot: selectedSlot })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallControlCallState', { state: callState })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallServiceBinding', { state: serviceBinding })} color={colors.secondary} />
      <SetupDetail direction={setup.direction} text={setup.text('s02CallAttempt', { state: attemptState })} color={colors.secondary} />
      {blockingReason ? <SetupDetail direction={setup.direction} text={blockingReason} color={colors.secondary} /> : null}
    </ReadinessRow>
  );
};
