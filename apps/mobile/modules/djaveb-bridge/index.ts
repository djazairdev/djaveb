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
    | 'identity_rejected'
    | 'cleanup_failed'
    | 'timeout';
  observedUid?: number;
  cleanup: 'not_started' | 'confirmed' | 'failed';
}>;

export type NativeLocaleSettings = Readonly<{
  preferredLocale: string;
  systemLocale: string;
}>;

export interface DjavebBridgeModule {
  ping(): string;
  getAnalyticsInstallationId(): Promise<string>;
  createAnalyticsUuid(): Promise<string>;
  readAnalyticsQueueState(): Promise<string | null>;
  appendAnalyticsEvent(serializedRequest: string): Promise<string>;
  getNativeTelephonyCapabilities(): Promise<NativeTelephonyCapabilities>;
  getSetupReadiness(): Promise<NativeSetupReadiness>;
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
