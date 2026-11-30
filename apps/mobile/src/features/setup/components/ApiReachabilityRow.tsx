import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { ApiReachability } from '../hooks';
import type { SetupColors } from '../types';

const statusKey = (state: ApiReachability) => {
  if (state === 'reachable') return 's02ApiReachable';
  if (state === 'checking') return 's02Checking';
  return 's02RetryableError';
};

const toneFor = (state: ApiReachability): ReadinessTone => {
  if (state === 'reachable') return 'success';
  if (state === 'checking') return 'checking';
  return 'error';
};

export const ApiReachabilityRow = ({ setup, colors }: Readonly<{ setup: DeviceReadinessController; colors: SetupColors }>) => (
  <ReadinessRow
    direction={setup.direction}
    label={setup.text('s02RowApi')}
    status={setup.text(statusKey(setup.apiReachability))}
    tone={toneFor(setup.apiReachability)}
    actionLabel={setup.apiReachability === 'reachable' ? undefined : setup.text('s02ActionRetry')}
    onAction={setup.apiReachability === 'reachable' ? undefined : () => void setup.refresh()}
    actionDisabled={setup.apiReachability === 'checking'}
  >
    <SetupDetail direction={setup.direction} text={setup.text('s02ApiDescription')} color={colors.secondary} />
  </ReadinessRow>
);
