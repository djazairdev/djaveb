import { requireNativeModule } from 'expo-modules-core';

export type NativeTelephonyCapabilities = Readonly<{
  telephonyHardwareFeatureAvailable: boolean;
  callAudioCompatibility: 'unknown';
  liveCallRoutingAvailable: false;
}>;

export interface DjavebBridgeModule {
  ping(): string;
  getAnalyticsInstallationId(): Promise<string>;
  createAnalyticsUuid(): Promise<string>;
  readAnalyticsQueueState(): Promise<string | null>;
  appendAnalyticsEvent(serializedRequest: string): Promise<string>;
  getNativeTelephonyCapabilities(): Promise<NativeTelephonyCapabilities>;
}

export const DjavebBridge = requireNativeModule<DjavebBridgeModule>('DjavebBridge');

declare global {
  var __djavebNativeTelephonyCapabilities: (() => Promise<NativeTelephonyCapabilities>) | undefined;
}

if (__DEV__) {
  globalThis.__djavebNativeTelephonyCapabilities = () => DjavebBridge.getNativeTelephonyCapabilities();
}
