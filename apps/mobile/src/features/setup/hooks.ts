import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getDirection, resolveLocale, translate, type Locale, type MessageKey } from '@djaveb/i18n';
import { ApiClientError, createApiClient } from '@djaveb/api-client';

import { DjavebBridge, type NativeSetupReadiness } from '../../../modules/djaveb-bridge';
import { createLatestRequestGuard, withDeadline } from './request-guards';

const API_ORIGIN = 'https://staging.ksarjs.com';
const NATIVE_CHECK_DEADLINE_MS = 8000;
const API_CHECK_DEADLINE_MS = 6000;

const apiClient = createApiClient({
  baseUrl: API_ORIGIN,
  credentials: 'omit',
  requestTimeoutMs: 5000,
});

export type ApiReachability = 'checking' | 'reachable' | 'offline' | 'error' | 'timeout';

export const useDeviceReadiness = () => {
  const nativeRequestGuard = useRef(createLatestRequestGuard()).current;
  const apiRequestGuard = useRef(createLatestRequestGuard()).current;
  const [readiness, setReadiness] = useState<NativeSetupReadiness | null>(null);
  const [nativeCheckState, setNativeCheckState] = useState<'checking' | 'ready' | 'error' | 'timeout'>('checking');
  const [apiReachability, setApiReachability] = useState<ApiReachability>('checking');
  const [locale, setLocale] = useState<Locale>('ar');
  const [instructions, setInstructions] = useState<'rx' | 'tx' | 'telephony' | null>(null);
  const [shizukuRationaleVisible, setShizukuRationaleVisible] = useState(false);
  const [phoneRationaleVisible, setPhoneRationaleVisible] = useState(false);
  const [permissionActionState, setPermissionActionState] = useState<'idle' | 'checking' | 'error'>('idle');
  const [simSelectionPending, setSimSelectionPending] = useState(false);
  const [localeSaveFailed, setLocaleSaveFailed] = useState(false);

  const checkApi = useCallback(async () => {
    setApiReachability('checking');
    await apiRequestGuard.run(
      () => withDeadline(apiClient.checkHealth(), API_CHECK_DEADLINE_MS),
      (response) => setApiReachability(response.status === 'ok' ? 'reachable' : 'error'),
      (error) => {
      const isTimeout = error instanceof Error && error.message === 'setup_check_timeout';
      const isAbort = error instanceof Error && error.name === 'AbortError';
      setApiReachability(isTimeout || isAbort ? 'timeout' : error instanceof ApiClientError ? 'error' : 'offline');
      },
    );
  }, [apiRequestGuard]);

  const checkNative = useCallback(async () => {
    setReadiness(null);
    setNativeCheckState('checking');
    await nativeRequestGuard.run(
      () => withDeadline(DjavebBridge.getSetupReadiness(), NATIVE_CHECK_DEADLINE_MS),
      (current) => {
        setReadiness(current);
        setNativeCheckState('ready');
      },
      (error) => setNativeCheckState(error instanceof Error && error.message === 'setup_check_timeout' ? 'timeout' : 'error'),
    );
  }, [nativeRequestGuard]);

  const refresh = useCallback(async () => {
    await Promise.all([checkNative(), checkApi()]);
  }, [checkApi, checkNative]);

  const refreshNative = useCallback(async () => {
    await checkNative();
  }, [checkNative]);

  useEffect(() => {
    void refresh();
    void DjavebBridge.getLocaleSettings().then((settings) => {
      setLocale(resolveLocale(settings.preferredLocale || settings.systemLocale, 'ar'));
    }).catch(() => setLocale('ar'));
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    const invalidation = DjavebBridge.addListener('onSetupEvidenceInvalidated', () => {
      setReadiness(null);
      setNativeCheckState('checking');
      void refresh();
    });
    return () => {
      listener.remove();
      invalidation.remove();
      nativeRequestGuard.invalidate();
      apiRequestGuard.invalidate();
    };
  }, [apiRequestGuard, nativeRequestGuard, refresh]);

  const selectSim = useCallback(async (slotIndex: number) => {
    setSimSelectionPending(true);
    setNativeCheckState('checking');
    let selectionFailed = false;
    try {
      const isLatest = await nativeRequestGuard.run(
        () => DjavebBridge.selectSetupSim(slotIndex),
        (current) => {
          setReadiness(current);
          setNativeCheckState('ready');
        },
        () => {
          selectionFailed = true;
          setNativeCheckState('error');
        },
      );
      if (!isLatest || selectionFailed) await refreshNative();
    } finally {
      setSimSelectionPending(false);
    }
  }, [nativeRequestGuard, refreshNative]);

  const requestShizukuPermission = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.requestShizukuPermission();
      setShizukuRationaleVisible(false);
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
    await refreshNative();
  }, [refreshNative]);

  const requestPhoneStatePermission = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.requestPhoneStatePermission();
      setPhoneRationaleVisible(false);
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
    await refreshNative();
  }, [refreshNative]);

  const changeLocale = useCallback(async (nextLocale: Locale) => {
    setLocaleSaveFailed(false);
    try {
      await DjavebBridge.savePreferredLocale(nextLocale);
      setLocale(nextLocale);
    } catch {
      setLocaleSaveFailed(true);
    }
  }, []);

  const openAppPermissionSettings = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.openAppPermissionSettings();
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
  }, []);

  const text = useCallback((key: MessageKey, values?: Readonly<Record<string, string>>) => translate(locale, key, values), [locale]);

  return {
    apiReachability,
    changeLocale,
    direction: getDirection(locale),
    instructions,
    locale,
    localeSaveFailed,
    nativeCheckState,
    openAppPermissionSettings,
    permissionActionState,
    phoneRationaleVisible,
    readiness,
    refresh,
    requestPhoneStatePermission,
    requestShizukuPermission,
    selectSim,
    simSelectionPending,
    setInstructions,
    setPhoneRationaleVisible,
    setShizukuRationaleVisible,
    shizukuRationaleVisible,
    text,
  };
};

export type DeviceReadinessController = ReturnType<typeof useDeviceReadiness>;
