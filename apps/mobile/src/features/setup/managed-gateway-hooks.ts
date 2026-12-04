import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { translateMobileGateway, type Locale, type MobileGatewayMessageKey } from '@djaveb/i18n';
import { DjavebBridge, type ManagedGatewayStatus } from '../../../modules/djaveb-bridge';
import { mobileApiClient } from '../../lib/api-client';
import {
  logManagedGatewayOperationBlocked,
  logManagedGatewayOperationFailure,
} from '../../lib/managed-gateway-diagnostics';

export type ManagedGatewayOperation = 'idle' | 'enrolling' | 'starting' | 'stopping' | 'forgetting';

export const useManagedGateway = (locale: Locale) => {
  const [status, setStatus] = useState<ManagedGatewayStatus | null>(null);
  const [pairingToken, setPairingToken] = useState('');
  const [displayName, setDisplayName] = useState('OPPO CPH2203');
  const [operation, setOperation] = useState<ManagedGatewayOperation>('idle');
  const [notice, setNotice] = useState<MobileGatewayMessageKey | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await DjavebBridge.getManagedGatewayStatus());
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('refresh', error);
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const appStateListener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    const nativeListener = DjavebBridge.addListener('onSetupEvidenceInvalidated', () => void refresh());
    return () => {
      appStateListener.remove();
      nativeListener.remove();
    };
  }, [refresh]);

  const enroll = useCallback(async () => {
    const token = pairingToken.trim();
    const name = displayName.trim();
    if (token.length === 0) {
      setNotice('pairingTokenRequired');
      setNoticeIsError(true);
      return;
    }
    setOperation('enrolling');
    setNotice(null);
    try {
      const priorStatus = await DjavebBridge.getManagedGatewayStatus();
      setStatus(priorStatus);
      if (!priorStatus.canEncrypt) {
        logManagedGatewayOperationBlocked('enrollment', 'secure_store_unavailable');
        setNotice('secureStoreFailed');
        setNoticeIsError(true);
        return;
      }
      const deviceInfo = await DjavebBridge.getManagedGatewayDeviceInfo();
      const enrollment = await mobileApiClient.enrollDevice({
        pairingToken: token,
        displayName: name,
        model: deviceInfo.model || undefined,
        osBuild: deviceInfo.osBuild || undefined,
      });
      const saved = await DjavebBridge.configureManagedGateway(JSON.stringify({
        deviceId: enrollment.device.id,
        deviceToken: enrollment.deviceToken,
        apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://staging.ksarjs.com',
        displayName: name,
        notificationTitle: translateMobileGateway(locale, 'title'),
        notificationText: translateMobileGateway(locale, 'stoppedStatus'),
        connectedNotificationText: translateMobileGateway(locale, 'connectedStatus'),
        reconnectingNotificationText: translateMobileGateway(locale, 'reconnectingStatus'),
        stopActionLabel: translateMobileGateway(locale, 'stopAction'),
      }));
      if (!saved) {
        logManagedGatewayOperationBlocked('enrollment', 'credential_storage_failed');
        setNotice('secureStoreFailed');
        setNoticeIsError(true);
        return;
      }
      setPairingToken('');
      setNotice('enrolledNotice');
      setNoticeIsError(false);
      await refresh();
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('enrollment', error);
      setNotice('enrollmentFailed');
      setNoticeIsError(true);
    } finally {
      setOperation('idle');
    }
  }, [displayName, locale, pairingToken, refresh]);

  const start = useCallback(async () => {
    setOperation('starting');
    setNotice(null);
    try {
      const permissionsReady = await DjavebBridge.requestManagedGatewayPermissions();
      await refresh();
      if (!permissionsReady) {
        logManagedGatewayOperationBlocked('start', 'permission_request_denied');
        setNotice('permissionRequestFailed');
        setNoticeIsError(true);
        return;
      }
      await DjavebBridge.startManagedGateway();
      setNotice(null);
      setStatus((current) => current ? { ...current, isRunning: true, isConnected: false } : current);
      setTimeout(() => void refresh(), 750);
      setTimeout(() => void refresh(), 2500);
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('start', error);
      setNotice('startFailed');
      setNoticeIsError(true);
    } finally {
      setOperation('idle');
    }
  }, [refresh]);

  const requestPermissions = useCallback(async () => {
    setOperation('starting');
    setNotice(null);
    try {
      await DjavebBridge.requestManagedGatewayPermissions();
      const current = await DjavebBridge.getManagedGatewayStatus();
      setStatus(current);
      if (current.phoneStatePermission !== 'granted' || current.sendSmsPermission !== 'granted' ||
        current.notificationPermission !== 'granted') {
        logManagedGatewayOperationBlocked('permissions', 'permission_request_denied');
        setNotice('permissionRequestFailed');
        setNoticeIsError(true);
      }
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('permissions', error);
      setNotice('permissionRequestFailed');
      setNoticeIsError(true);
    } finally {
      setOperation('idle');
    }
  }, []);

  const stop = useCallback(async () => {
    setOperation('stopping');
    setNotice(null);
    try {
      await DjavebBridge.stopManagedGateway();
      setStatus((current) => current ? { ...current, isRunning: false, isConnected: false } : current);
      setTimeout(() => void refresh(), 500);
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('stop', error);
      setNotice('stopFailed');
      setNoticeIsError(true);
    } finally {
      setOperation('idle');
    }
  }, [refresh]);

  const forget = useCallback(async () => {
    setOperation('forgetting');
    setNotice(null);
    try {
      const cleared = await DjavebBridge.forgetManagedGateway();
      if (!cleared) {
        logManagedGatewayOperationBlocked('forget', 'credential_storage_failed');
        setNotice('forgetFailed');
        setNoticeIsError(true);
        return;
      }
      await refresh();
    } catch (error: unknown) {
      logManagedGatewayOperationFailure('forget', error);
      setNotice('forgetFailed');
      setNoticeIsError(true);
    } finally {
      setOperation('idle');
    }
  }, [refresh]);

  return {
    displayName,
    enroll,
    forget,
    notice,
    noticeIsError,
    operation,
    pairingToken,
    refresh,
    requestPermissions,
    setDisplayName,
    setPairingToken,
    start,
    status,
    stop,
  };
};

export type ManagedGatewayController = ReturnType<typeof useManagedGateway>;
