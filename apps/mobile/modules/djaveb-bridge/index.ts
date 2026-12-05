import { requireNativeModule } from 'expo-modules-core';

export type NativeTelephonyCapabilities = Readonly<{
  telephonyHardwareFeatureAvailable: boolean;
  callAudioCompatibility: 'unknown';
  liveCallRoutingAvailable: false;
}>;

export type SetupSim = Readonly<{
  slotIndex: number;
  carrierLabel: string;
}>;

export type NativeSetupReadiness = Readonly<{
  shizukuInstalled: 'installed' | 'not_installed' | 'unknown';
  shizukuService: 'running' | 'not_running' | 'unknown';
  shizukuPermission: 'granted' | 'not_granted' | 'unknown';
  telephonyFeatureAvailable: boolean;
  phoneStatePermission: 'granted' | 'denied' | 'not_requested';
  phoneStateSettingsRequired: boolean;
  simListState: 'needs_permission' | 'available' | 'empty' | 'unsupported' | 'error';
  sims: readonly SetupSim[];
  selectedSimSlot: number;
}>;

export type ShizukuIdentityProbeResult = Readonly<{
  status:
    | 'busy'
    | 'cancelled'
    | 'service_not_running'
    | 'access_required'
    | 'verified'
    | 'access_revoked'
    | 'service_died'
    | 'service_error'
    | 'service_start_failed'
    | 'identity_rejected'
    | 'cleanup_failed'
    | 'timeout';
  observedUid?: number;
  managerVersion?: string;
  capabilities?: Readonly<{
    callPhonePermission: 'granted' | 'denied' | 'not_checkable';
    answerPhoneCallsPermission: 'granted' | 'denied' | 'not_checkable';
    callAudioInterceptionPermission: 'granted' | 'denied' | 'not_checkable';
    captureAudioOutputPermission: 'granted' | 'denied' | 'not_checkable';
    recordAudioPermission: 'granted' | 'denied' | 'not_checkable';
    readPhoneStatePermission: 'granted' | 'denied' | 'not_checkable';
    modifyPhoneStatePermission: 'granted' | 'denied' | 'not_checkable';
    modifyAudioRoutingPermission: 'granted' | 'denied' | 'not_checkable';
    telephonyCallingFeature: 'available' | 'unavailable' | 'not_checkable';
    telecomManagerAccess: 'available' | 'unavailable' | 'not_checkable';
    telecomCallState: 'idle' | 'in_call' | 'not_checkable';
    telecomCallStateException: string;
    callCapableAccountsState: 'available' | 'empty' | 'not_readable' | 'not_checkable';
    callCapableAccountsQueryException: string;
    callCapableAccountCount?: number;
    selectedVoiceAccountMatch: 'matched' | 'no_match' | 'ambiguous' | 'not_checkable' | 'selected_sim_unavailable';
    telecomContextPackage: string;
    telecomContextOpPackage: string;
    telecomBinderProbeState: 'available' | 'not_checkable' | 'unsupported' | 'debug_build_required' | 'identity_rejected' | 'service_unavailable' | 'descriptor_mismatch' | 'signature_unavailable' | 'query_failed';
    telecomBinderDescriptorState: 'verified' | 'mismatch' | 'not_checkable';
    telecomBinderSignatureState: 'verified' | 'unavailable' | 'not_checkable';
    telecomBinderCallState: 'idle' | 'in_call' | 'not_checkable';
    telecomBinderCallStateException: string;
    telecomBinderAccountsState: 'available' | 'empty' | 'not_readable' | 'not_checkable';
    telecomBinderAccountsQueryException: string;
    telecomBinderAccountCount?: number;
    telecomBinderSelectedVoiceAccountMatch: 'matched' | 'no_match' | 'ambiguous' | 'not_checkable' | 'selected_sim_unavailable';
    telecomBinderAccountListMatch: 'matched' | 'mismatch' | 'not_checkable';
  }>;
  cleanup: 'not_started' | 'confirmed' | 'failed';
}>;

export type NativeLocaleSettings = Readonly<{
  preferredLocale: string;
  systemLocale: string;
}>;

export type ManagedGatewayStatus = Readonly<{
  sendSmsPermission: 'granted' | 'denied';
  phoneStatePermission: 'granted' | 'denied';
  notificationPermission: 'granted' | 'denied';
  selectedSimSlot: number;
  slotIndex: number;
  carrierLabel: string;
  selectedSubscriptionActive: boolean;
  isDjezzyCarrier: boolean;
  model: string;
  osBuild: string;
  canStart: boolean;
  canRunForegroundService: boolean;
  hasCredential: boolean;
  isRunning: boolean;
  isConnected: boolean;
  canEncrypt: boolean;
}>;

export type ManagedGatewayDeviceInfo = Readonly<{
  model: string;
  osBuild: string;
}>;

export interface DjavebBridgeModule {
  ping(): string;
  getAnalyticsInstallationId(): Promise<string>;
  createAnalyticsUuid(): Promise<string>;
  readAnalyticsQueueState(): Promise<string | null>;
  appendAnalyticsEvent(serializedRequest: string): Promise<string>;
  getNativeTelephonyCapabilities(): Promise<NativeTelephonyCapabilities>;
  getSetupReadiness(): Promise<NativeSetupReadiness>;
  getManagedGatewayStatus(): Promise<ManagedGatewayStatus>;
  getManagedGatewayDeviceInfo(): Promise<ManagedGatewayDeviceInfo>;
  configureManagedGateway(serializedConfiguration: string): Promise<boolean>;
  postManagedGatewayEnrollment(serializedRequest: string): Promise<string>;
  requestManagedGatewayPermissions(): Promise<boolean>;
  startManagedGateway(): Promise<ManagedGatewayStatus>;
  stopManagedGateway(): Promise<void>;
  forgetManagedGateway(): Promise<boolean>;
  requestShizukuPermission(): Promise<boolean>;
  verifyShizukuUserServiceIdentity(): Promise<ShizukuIdentityProbeResult>;
  cancelShizukuUserServiceIdentityProbe(): void;
  requestPhoneStatePermission(): Promise<unknown>;
  selectSetupSim(slotIndex: number): Promise<NativeSetupReadiness>;
  getLocaleSettings(): Promise<NativeLocaleSettings>;
  getSystemBottomInsetDp(): Promise<number | null>;
  savePreferredLocale(locale: 'ar' | 'fr' | 'en'): Promise<'ar' | 'fr' | 'en'>;
  openAppPermissionSettings(): Promise<void>;
  addListener(eventName: 'onSetupEvidenceInvalidated', listener: () => void): { remove: () => void };
}

export const DjavebBridge = requireNativeModule<DjavebBridgeModule>('DjavebBridge');

declare global {
  var __djavebNativeTelephonyCapabilities: (() => Promise<NativeTelephonyCapabilities>) | undefined;
  var __djavebNativeSetupReadiness: (() => Promise<NativeSetupReadiness>) | undefined;
}

if (__DEV__) {
  globalThis.__djavebNativeTelephonyCapabilities = () => DjavebBridge.getNativeTelephonyCapabilities();
  globalThis.__djavebNativeSetupReadiness = () => DjavebBridge.getSetupReadiness();
}
