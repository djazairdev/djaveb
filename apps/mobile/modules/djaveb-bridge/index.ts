import { requireNativeModule } from 'expo-modules-core';

export interface DjavebBridgeModule {
  ping(): string;
}

export const DjavebBridge = requireNativeModule<DjavebBridgeModule>('DjavebBridge');
