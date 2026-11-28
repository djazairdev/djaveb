import { requireNativeModule } from 'expo-modules-core';

export interface DjavebBridgeModule {
  ping(): string;
  getAnalyticsInstallationId(): Promise<string>;
  createAnalyticsUuid(): Promise<string>;
  readAnalyticsQueueState(): Promise<string | null>;
  appendAnalyticsEvent(serializedRequest: string): Promise<string>;
}

export const DjavebBridge = requireNativeModule<DjavebBridgeModule>('DjavebBridge');
