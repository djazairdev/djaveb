import { ReadinessRow } from './ReadinessRow';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

export const AudioEvidenceRows = ({ setup, colors }: Readonly<{ setup: DeviceReadinessController; colors: SetupColors }>) => (
  <>
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowRx')}
      status={setup.text('s02NotTested')}
      tone="muted"
      actionLabel={setup.text('s02ActionInstructions')}
      onAction={() => setup.setInstructions(setup.instructions === 'rx' ? null : 'rx')}
    >
      {setup.instructions === 'rx' ? <SetupDetail direction={setup.direction} text={setup.text('s02RxInstructions')} color={colors.secondary} /> : null}
    </ReadinessRow>
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowTx')}
      status={setup.text('s02NotTested')}
      tone="muted"
      actionLabel={setup.text('s02ActionInstructions')}
      onAction={() => setup.setInstructions(setup.instructions === 'tx' ? null : 'tx')}
    >
      {setup.instructions === 'tx' ? <SetupDetail direction={setup.direction} text={setup.text('s02TxInstructions')} color={colors.secondary} /> : null}
    </ReadinessRow>
  </>
);
