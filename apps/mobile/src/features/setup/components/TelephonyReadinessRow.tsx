import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

export const TelephonyReadinessRow = ({ setup, colors, isUnavailable, unavailableStatus, unavailableTone }: Readonly<{
  setup: DeviceReadinessController;
  colors: SetupColors;
  isUnavailable: boolean;
  unavailableStatus: string;
  unavailableTone: ReadinessTone;
}>) => {
  const available = setup.readiness?.telephonyFeatureAvailable === true;
  const showInstructions = setup.instructions === 'telephony';
  return (
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowTelephony')}
      status={isUnavailable ? unavailableStatus : setup.text(available ? 's02Verified' : 's02Unsupported')}
      tone={isUnavailable ? unavailableTone : available ? 'success' : 'error'}
      actionLabel={available ? undefined : setup.text(isUnavailable ? 's02ActionRetry' : 's02ActionInstructions')}
      onAction={available ? undefined : isUnavailable ? () => void setup.refresh() : () => setup.setInstructions(showInstructions ? null : 'telephony')}
      actionDisabled={setup.nativeCheckState === 'checking'}
    >
      {showInstructions ? (
        <SetupDetail direction={setup.direction} text={setup.text('s02TelephonyInstructions')} color={colors.secondary} />
      ) : null}
    </ReadinessRow>
  );
};
