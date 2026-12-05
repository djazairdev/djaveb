import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getDirection, translate, type Locale, type MessageKey } from '@djaveb/i18n';
import { ApiClientError } from '@djaveb/api-client';

import {
  DjavebBridge,
  type NativeCallControlReadiness,
  type NativeSetupReadiness,
  type ShizukuIdentityProbeResult,
} from '../../../modules/djaveb-bridge';
import { mobileApiClient } from '../../lib/api-client';
import { createLatestRequestGuard, withDeadline } from '../../lib/request-guards';

const NATIVE_CHECK_DEADLINE_MS = 8000;
const API_CHECK_DEADLINE_MS = 6000;

export type ApiReachability = 'checking' | 'reachable' | 'offline' | 'error' | 'timeout';

export const useDeviceReadiness = (
  locale: Locale,
  changeLocale: (locale: Locale) => Promise<boolean>,
  localeSaveFailed: boolean,
) => {
  const nativeRequestGuard = useRef(createLatestRequestGuard()).current;
  const apiRequestGuard = useRef(createLatestRequestGuard()).current;
  const identityProbeGeneration = useRef(0);
  const [readiness, setReadiness] = useState<NativeSetupReadiness | null>(null);
  const [callControlReadiness, setCallControlReadiness] = useState<NativeCallControlReadiness | null>(null);
  const [nativeCheckState, setNativeCheckState] = useState<'checking' | 'ready' | 'error' | 'timeout'>('checking');
  const [apiReachability, setApiReachability] = useState<ApiReachability>('checking');
  const [instructions, setInstructions] = useState<'rx' | 'tx' | 'telephony' | null>(null);
  const [shizukuRationaleVisible, setShizukuRationaleVisible] = useState(false);
  const [phoneRationaleVisible, setPhoneRationaleVisible] = useState(false);
  const [permissionActionState, setPermissionActionState] = useState<'idle' | 'checking' | 'error'>('idle');
  const [simSelectionPending, setSimSelectionPending] = useState(false);
  const [identityProbe, setIdentityProbe] = useState<ShizukuIdentityProbeResult | null>(null);
  const [identityProbePending, setIdentityProbePending] = useState(false);

  const resetIdentityProbe = useCallback(() => {
    identityProbeGeneration.current += 1;
    setIdentityProbe(null);
    setIdentityProbePending(false);
    DjavebBridge.cancelShizukuUserServiceIdentityProbe();
  }, []);

  const checkApi = useCallback(async () => {
    setApiReachability('checking');
    await apiRequestGuard.run(
      () => withDeadline(mobileApiClient.checkHealth(), API_CHECK_DEADLINE_MS),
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
      () => withDeadline(Promise.all([DjavebBridge.getSetupReadiness(), DjavebBridge.getCallControlReadiness()]), NATIVE_CHECK_DEADLINE_MS),
      ([current, callControl]) => {
        setReadiness(current);
        setCallControlReadiness(callControl);
        setNativeCheckState('ready');
        if (current.shizukuService !== 'running' || current.shizukuPermission !== 'granted') resetIdentityProbe();
      },
      (error) => {
        setCallControlReadiness(null);
        setNativeCheckState(error instanceof Error && error.message === 'setup_check_timeout' ? 'timeout' : 'error');
      },
    );
  }, [nativeRequestGuard, resetIdentityProbe]);

  const refresh = useCallback(async () => {
    await Promise.all([checkNative(), checkApi()]);
  }, [checkApi, checkNative]);

  const refreshNative = useCallback(async () => {
    await checkNative();
  }, [checkNative]);

  useEffect(() => {
    void refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        resetIdentityProbe();
        void refresh();
      }
    });
    const invalidation = DjavebBridge.addListener('onSetupEvidenceInvalidated', () => {
      resetIdentityProbe();
      setReadiness(null);
      setNativeCheckState('checking');
      void refresh();
    });
    return () => {
      listener.remove();
      invalidation.remove();
      DjavebBridge.cancelShizukuUserServiceIdentityProbe();
      nativeRequestGuard.invalidate();
      apiRequestGuard.invalidate();
    };
  }, [apiRequestGuard, nativeRequestGuard, refresh, resetIdentityProbe]);

  const verifyShizukuIdentity = useCallback(async () => {
    const generation = identityProbeGeneration.current;
    setIdentityProbePending(true);
    try {
      const result = await DjavebBridge.verifyShizukuUserServiceIdentity();
      if (generation === identityProbeGeneration.current) setIdentityProbe(result);
    } catch {
      if (generation === identityProbeGeneration.current) setIdentityProbe({ status: 'service_error', cleanup: 'not_started' });
    } finally {
      if (generation === identityProbeGeneration.current) setIdentityProbePending(false);
    }
  }, []);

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

  const openAppPermissionSettings = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.openAppPermissionSettings();
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
  }, []);

  const openCallControlConsent = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.openCallControlConsent();
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
  }, []);

  const openCallControlDebugTest = useCallback(async () => {
    setPermissionActionState('checking');
    try {
      await DjavebBridge.openCallControlDebugTest();
      setPermissionActionState('idle');
    } catch {
      setPermissionActionState('error');
    }
  }, []);

  const text = useCallback((key: MessageKey, values?: Readonly<Record<string, string>>) => translate(locale, key, values), [locale]);

  return {
    apiReachability,
    changeLocale,
    callControlReadiness,
    direction: getDirection(locale),
    instructions,
    identityProbe,
    identityProbePending,
    locale,
    localeSaveFailed,
    nativeCheckState,
    openAppPermissionSettings,
    openCallControlConsent,
    openCallControlDebugTest,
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
    verifyShizukuIdentity,
    shizukuRationaleVisible,
    text,
  };
};

export type DeviceReadinessController = ReturnType<typeof useDeviceReadiness>;
