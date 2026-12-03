import type { MessageKey } from '@djaveb/i18n';
import type { ShizukuIdentityProbeResult } from '../../../../modules/djaveb-bridge';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

type ShizukuCapabilityReportProps = Readonly<{
  result: ShizukuIdentityProbeResult;
  setup: DeviceReadinessController;
  colors: SetupColors;
}>;

export const ShizukuCapabilityReport = ({ result, setup, colors }: ShizukuCapabilityReportProps) => {
  const capabilities = result.capabilities;
  if (!capabilities && !result.managerVersion) return null;

  const rows: ReadonlyArray<Readonly<{ label: MessageKey; value: string }>> = capabilities ? [
    { label: 's02PermissionCallPhone', value: capabilities.callPhonePermission },
    { label: 's02PermissionAnswerPhoneCalls', value: capabilities.answerPhoneCallsPermission },
    { label: 's02PermissionCallAudioInterception', value: capabilities.callAudioInterceptionPermission },
    { label: 's02PermissionCaptureAudioOutput', value: capabilities.captureAudioOutputPermission },
    { label: 's02PermissionRecordAudio', value: capabilities.recordAudioPermission },
    { label: 's02PermissionReadPhoneState', value: capabilities.readPhoneStatePermission },
    { label: 's02PermissionModifyPhoneState', value: capabilities.modifyPhoneStatePermission },
    { label: 's02PermissionModifyAudioRouting', value: capabilities.modifyAudioRoutingPermission },
    { label: 's02TelephonyCallingFeature', value: capabilities.telephonyCallingFeature },
    { label: 's02TelecomCallState', value: capabilities.telecomCallState },
  ] : [];

  return (
    <>
      {result.managerVersion ? (
        <SetupDetail direction={setup.direction} text={setup.text('s02ShizukuManagerVersion', { version: result.managerVersion })} color={colors.secondary} />
      ) : null}
      {rows.map((row) => (
        <SetupDetail
          key={row.label}
          direction={setup.direction}
          text={setup.text('s02CapabilityResult', { label: setup.text(row.label), state: setup.text(preflightStateKey(row.value)) })}
          color={colors.secondary}
        />
      ))}
      {capabilities ? <SetupDetail direction={setup.direction} text={setup.text('s02PreflightDisclaimer')} color={colors.secondary} /> : null}
    </>
  );
};

const preflightStateKey = (state: string): MessageKey => {
  switch (state) {
    case 'granted': return 's02PreflightGranted';
    case 'denied': return 's02PreflightDenied';
    case 'available': return 's02PreflightAvailable';
    case 'unavailable': return 's02PreflightUnavailable';
    case 'idle': return 's02PreflightIdle';
    case 'in_call': return 's02PreflightInCall';
    default: return 's02PreflightNotCheckable';
  }
};
