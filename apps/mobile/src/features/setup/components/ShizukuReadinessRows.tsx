import { Linking, StyleSheet, View } from 'react-native';

import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

type ShizukuReadinessRowsProps = Readonly<{
  setup: DeviceReadinessController;
  colors: SetupColors;
  isUnavailable: boolean;
  unavailableStatus: string;
  unavailableTone: ReadinessTone;
  onExternalActionFailure: () => void;
}>;

export const ShizukuReadinessRows = ({
  setup,
  colors,
  isUnavailable,
  unavailableStatus,
  unavailableTone,
  onExternalActionFailure,
}: ShizukuReadinessRowsProps) => {
  const readiness = setup.readiness;
  const installed = readiness?.shizukuInstalled === 'installed';
  const running = readiness?.shizukuService === 'running';
  const granted = readiness?.shizukuPermission === 'granted';
  const openGuide = (url: string) => {
    void Linking.openURL(url).catch(onExternalActionFailure);
  };
  const retryAction = () => void setup.refresh();
  const installAction = isUnavailable || readiness?.shizukuInstalled === 'unknown'
    ? retryAction
    : () => openGuide('https://shizuku.rikka.app/download/');
  const serviceAction = isUnavailable || readiness?.shizukuService === 'unknown'
    ? retryAction
    : () => openGuide('https://shizuku.rikka.app/guide/setup/');
  const grantAction = isUnavailable
    ? retryAction
    : running
      ? () => setup.setShizukuRationaleVisible(!setup.shizukuRationaleVisible)
      : () => openGuide('https://shizuku.rikka.app/guide/setup/');
  const status = (key: 's02Checking' | 's02RetryableError' | 's02Unknown') => setup.text(key);

  return (
    <>
      <ReadinessRow
        direction={setup.direction}
        label={setup.text('s02RowShizuku')}
        status={isUnavailable ? unavailableStatus : setup.text(installed ? 's02Verified' : readiness?.shizukuInstalled === 'not_installed' ? 's02NotInstalled' : 's02Unknown')}
        tone={isUnavailable ? unavailableTone : installed ? 'success' : readiness?.shizukuInstalled === 'not_installed' ? 'action' : 'error'}
        actionLabel={installed ? undefined : setup.text(isUnavailable || readiness?.shizukuInstalled === 'unknown' ? 's02ActionRetry' : 's02ActionInstall')}
        onAction={installed ? undefined : installAction}
        actionDisabled={setup.nativeCheckState === 'checking'}
      />
      <ReadinessRow
        direction={setup.direction}
        label={setup.text('s02RowService')}
        status={isUnavailable ? unavailableStatus : setup.text(running ? 's02Verified' : readiness?.shizukuService === 'not_running' ? 's02NotRunning' : 's02Unknown')}
        tone={isUnavailable ? unavailableTone : running ? 'success' : readiness?.shizukuService === 'not_running' ? 'action' : 'error'}
        actionLabel={running ? undefined : setup.text(isUnavailable || readiness?.shizukuService === 'unknown' ? 's02ActionRetry' : 's02ActionGuide')}
        onAction={running ? undefined : serviceAction}
        actionDisabled={setup.nativeCheckState === 'checking'}
      />
      <ReadinessRow
        direction={setup.direction}
        label={setup.text('s02RowGrant')}
        status={isUnavailable ? unavailableStatus : setup.text(granted ? 's02Verified' : readiness?.shizukuPermission === 'not_granted' ? 's02NeedsAuthorization' : 's02Unknown')}
        tone={isUnavailable ? unavailableTone : granted ? 'success' : 'action'}
        actionLabel={granted ? undefined : setup.text(isUnavailable || readiness?.shizukuPermission === 'unknown' && running ? 's02ActionRetry' : running ? 's02ActionAuthorize' : 's02ActionGuide')}
        onAction={granted ? undefined : grantAction}
        actionDisabled={setup.nativeCheckState === 'checking'}
      >
        {setup.shizukuRationaleVisible && !granted ? (
          <View style={[styles.rationale, { backgroundColor: colors.surface }]}>
            <SetupDetail direction={setup.direction} text={setup.text('s02ShizukuRationale')} color={colors.secondary} />
            <SetupActionButton
              label={setup.text('s02ActionConfirmShizuku')}
              direction={setup.direction}
              disabled={setup.permissionActionState === 'checking' || !running}
              onPress={() => void setup.requestShizukuPermission()}
            />
            {setup.permissionActionState === 'error' ? <SetupDetail direction={setup.direction} text={status('s02RetryableError')} color={colors.secondary} /> : null}
          </View>
        ) : null}
      </ReadinessRow>
    </>
  );
};

const styles = StyleSheet.create({
  rationale: {
    borderRadius: 14,
    gap: 12,
    padding: 12,
  },
});
