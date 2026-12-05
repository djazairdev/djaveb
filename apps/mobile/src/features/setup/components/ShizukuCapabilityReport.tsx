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

  const rows: ReadonlyArray<Readonly<{ label: MessageKey; value: string; isRawValue?: boolean; localizedValue?: MessageKey }>> = capabilities ? [
    { label: 's02PermissionCallPhone', value: capabilities.callPhonePermission },
    { label: 's02PermissionAnswerPhoneCalls', value: capabilities.answerPhoneCallsPermission },
    { label: 's02PermissionCallAudioInterception', value: capabilities.callAudioInterceptionPermission },
    { label: 's02PermissionCaptureAudioOutput', value: capabilities.captureAudioOutputPermission },
    { label: 's02PermissionRecordAudio', value: capabilities.recordAudioPermission },
    { label: 's02PermissionReadPhoneState', value: capabilities.readPhoneStatePermission },
    { label: 's02PermissionModifyPhoneState', value: capabilities.modifyPhoneStatePermission },
    { label: 's02PermissionModifyAudioRouting', value: capabilities.modifyAudioRoutingPermission },
    { label: 's02TelephonyCallingFeature', value: capabilities.telephonyCallingFeature },
    { label: 's02TelecomManagerAccess', value: capabilities.telecomManagerAccess },
    { label: 's02TelecomCallState', value: capabilities.telecomCallState },
    { label: 's02CallCapableAccountsState', value: capabilities.callCapableAccountsState },
    { label: 's02CallCapableAccountCount', value: capabilities.callCapableAccountCount === undefined ? setup.text('s02PreflightNotCheckable') : String(capabilities.callCapableAccountCount), isRawValue: true },
    { label: 's02SelectedVoiceAccountMatch', value: capabilities.selectedVoiceAccountMatch },
    { label: 's02TelecomContextPackage', value: capabilities.telecomContextPackage, isRawValue: true },
    { label: 's02TelecomContextOpPackage', value: capabilities.telecomContextOpPackage, isRawValue: true },
    { label: 's02TelecomCallStateException', value: capabilities.telecomCallStateException, isRawValue: true },
    { label: 's02CallCapableAccountsQueryException', value: capabilities.callCapableAccountsQueryException, isRawValue: true },
    { label: 's02TelecomBinderProbe', value: capabilities.telecomBinderProbeState, localizedValue: binderProbeStateKey(capabilities.telecomBinderProbeState) },
    { label: 's02TelecomBinderDescriptor', value: capabilities.telecomBinderDescriptorState, localizedValue: binderDescriptorStateKey(capabilities.telecomBinderDescriptorState) },
    { label: 's02TelecomBinderSignature', value: capabilities.telecomBinderSignatureState, localizedValue: binderSignatureStateKey(capabilities.telecomBinderSignatureState) },
    { label: 's02TelecomBinderCallState', value: capabilities.telecomBinderCallState },
    { label: 's02TelecomBinderCallStateException', value: capabilities.telecomBinderCallStateException, isRawValue: true },
    { label: 's02TelecomBinderAccountsState', value: capabilities.telecomBinderAccountsState },
    { label: 's02TelecomBinderAccountsException', value: capabilities.telecomBinderAccountsQueryException, isRawValue: true },
    { label: 's02TelecomBinderAccountCount', value: capabilities.telecomBinderAccountCount === undefined ? setup.text('s02PreflightNotCheckable') : String(capabilities.telecomBinderAccountCount), isRawValue: true },
    { label: 's02TelecomBinderAccountListMatch', value: capabilities.telecomBinderAccountListMatch, localizedValue: binderAccountListMatchKey(capabilities.telecomBinderAccountListMatch) },
    { label: 's02TelecomBinderSelectedMatch', value: capabilities.telecomBinderSelectedVoiceAccountMatch },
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
          text={setup.text('s02CapabilityResult', { label: setup.text(row.label), state: row.localizedValue ? setup.text(row.localizedValue) : row.isRawValue ? row.value : setup.text(preflightStateKey(row.value)) })}
          color={colors.secondary}
        />
      ))}
      {capabilities ? <SetupDetail direction={setup.direction} text={setup.text('s02PreflightDisclaimer')} color={colors.secondary} /> : null}
    </>
  );
};

const binderProbeStateKey = (state: string): MessageKey => {
  switch (state) {
    case 'available': return 's02BinderProbeAvailable';
    case 'unsupported': return 's02BinderProbeUnsupported';
    case 'debug_build_required': return 's02BinderProbeDebugBuildRequired';
    case 'identity_rejected': return 's02BinderProbeIdentityRejected';
    case 'service_unavailable': return 's02BinderProbeServiceUnavailable';
    case 'descriptor_mismatch': return 's02BinderProbeDescriptorMismatch';
    case 'signature_unavailable': return 's02BinderProbeSignatureUnavailable';
    case 'query_failed': return 's02BinderProbeQueryFailed';
    default: return 's02BinderProbeNotCheckable';
  }
};

const binderDescriptorStateKey = (state: string): MessageKey => {
  if (state === 'verified') return 's02BinderDescriptorVerified';
  if (state === 'mismatch') return 's02BinderDescriptorMismatch';
  return 's02PreflightNotCheckable';
};

const binderSignatureStateKey = (state: string): MessageKey => {
  if (state === 'verified') return 's02BinderSignatureVerified';
  if (state === 'unavailable') return 's02BinderSignatureUnavailable';
  return 's02PreflightNotCheckable';
};

const binderAccountListMatchKey = (state: string): MessageKey => {
  if (state === 'matched') return 's02BinderAccountListMatched';
  if (state === 'mismatch') return 's02BinderAccountListMismatch';
  return 's02BinderAccountListNotCheckable';
};

const preflightStateKey = (state: string): MessageKey => {
  switch (state) {
    case 'granted': return 's02PreflightGranted';
    case 'denied': return 's02PreflightDenied';
    case 'available': return 's02PreflightAvailable';
    case 'unavailable': return 's02PreflightUnavailable';
    case 'idle': return 's02PreflightIdle';
    case 'in_call': return 's02PreflightInCall';
    case 'matched': return 's02PreflightMatched';
    case 'no_match': return 's02PreflightNoMatch';
    case 'ambiguous': return 's02PreflightAmbiguous';
    case 'selected_sim_unavailable': return 's02PreflightSelectedSimUnavailable';
    case 'empty': return 's02PreflightEmpty';
    case 'not_readable': return 's02PreflightNotReadable';
    default: return 's02PreflightNotCheckable';
  }
};
