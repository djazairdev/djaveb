import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';
import type { DeviceReadinessController } from '../hooks';
import type { SetupColors } from '../types';

export const SimReadinessRow = ({ setup, colors, isUnavailable, unavailableStatus, unavailableTone }: Readonly<{
  setup: DeviceReadinessController;
  colors: SetupColors;
  isUnavailable: boolean;
  unavailableStatus: string;
  unavailableTone: ReadinessTone;
}>) => {
  const [instructionsVisible, setInstructionsVisible] = useState(false);
  const readiness = setup.readiness;
  const simListAvailable = readiness?.simListState === 'available';
  const selected = simListAvailable && readiness.selectedSimSlot >= 0;
  const statusKey = isUnavailable
    ? undefined
    : selected
      ? undefined
      : readiness?.simListState === 'unsupported'
        ? 's02Unsupported'
        : readiness?.phoneStatePermission === 'denied'
          ? 's02PermissionDenied'
          : readiness?.phoneStatePermission === 'not_requested'
            ? 's02NeedsPermission'
            : readiness?.simListState === 'empty'
              ? 's02NoSims'
              : readiness?.simListState === 'error'
                ? 's02RetryableError'
                : 's02SelectSim';
  const status = isUnavailable
    ? unavailableStatus
    : selected
      ? setup.text('s02SelectedSim', { slot: new Intl.NumberFormat(setup.locale).format((readiness?.selectedSimSlot ?? -1) + 1) })
      : setup.text(statusKey ?? 's02Unknown');
  const tone: ReadinessTone = isUnavailable
    ? unavailableTone
    : selected
      ? 'success'
      : readiness?.phoneStatePermission === 'denied' || readiness?.simListState === 'error' || readiness?.simListState === 'unsupported'
        ? 'error'
        : 'action';
  const settingsRequired = readiness?.phoneStateSettingsRequired === true && readiness.simListState !== 'unsupported';
  const canExplainPermission = readiness?.simListState !== 'unsupported' && readiness?.phoneStatePermission !== 'granted' && !settingsRequired;
  const shouldShowInstructions = readiness?.simListState === 'empty' || readiness?.simListState === 'unsupported';
  const actionLabel = isUnavailable
    ? setup.text('s02ActionRetry')
    : settingsRequired
      ? setup.text('s02ActionOpenSettings')
      : canExplainPermission
        ? setup.text('s02ActionRequestPhone')
        : readiness?.simListState === 'error' || readiness?.simListState === 'needs_permission'
          ? setup.text('s02ActionRetry')
          : shouldShowInstructions
            ? setup.text('s02ActionInstructions')
            : undefined;
  const onAction = isUnavailable || readiness?.simListState === 'error' || readiness?.simListState === 'needs_permission'
    ? () => void setup.refresh()
    : settingsRequired
      ? () => void setup.openAppPermissionSettings()
      : canExplainPermission
        ? () => setup.setPhoneRationaleVisible(!setup.phoneRationaleVisible)
        : shouldShowInstructions
          ? () => setInstructionsVisible(!instructionsVisible)
          : undefined;

  return (
    <ReadinessRow
      direction={setup.direction}
      label={setup.text('s02RowSim')}
      status={status}
      tone={tone}
      actionLabel={selected ? undefined : actionLabel}
      onAction={selected ? undefined : onAction}
      actionDisabled={setup.nativeCheckState === 'checking' || setup.permissionActionState === 'checking' || setup.simSelectionPending}
    >
      {canExplainPermission && setup.phoneRationaleVisible ? (
        <View style={[styles.rationale, { backgroundColor: colors.surface }]}>
          <SetupDetail direction={setup.direction} text={setup.text('s02PhoneRationale')} color={colors.secondary} />
          <SetupActionButton
            label={setup.text('s02ActionConfirmPhone')}
            direction={setup.direction}
            disabled={setup.permissionActionState === 'checking'}
            onPress={() => void setup.requestPhoneStatePermission()}
          />
          {setup.permissionActionState === 'error' ? <SetupDetail direction={setup.direction} text={setup.text('s02RetryableError')} color={colors.secondary} /> : null}
        </View>
      ) : null}
      {settingsRequired ? <SetupDetail direction={setup.direction} text={setup.text('s02PhoneRationale')} color={colors.secondary} /> : null}
      {shouldShowInstructions && instructionsVisible ? (
        <SetupDetail direction={setup.direction} text={setup.text('s02NoSimInstructions')} color={colors.secondary} />
      ) : null}
      {simListAvailable ? (
        <View style={styles.options}>
          {!selected ? <SetupDetail direction={setup.direction} text={setup.text('s02SelectSim')} color={colors.secondary} /> : null}
          {readiness.sims.map((sim) => {
            const simLabel = sim.carrierLabel || setup.text('s02SimSlot', { slot: new Intl.NumberFormat(setup.locale).format(sim.slotIndex + 1) });
            return (
              <Pressable
                key={sim.slotIndex}
                accessibilityRole="radio"
                accessibilityLabel={simLabel}
                accessibilityState={{ selected: readiness.selectedSimSlot === sim.slotIndex, disabled: setup.simSelectionPending }}
                disabled={setup.simSelectionPending}
                onPress={() => void setup.selectSim(sim.slotIndex)}
                style={[styles.option, { borderColor: colors.border, opacity: setup.simSelectionPending ? 0.5 : 1 }, setup.direction === 'rtl' ? styles.reverse : undefined]}
              >
                <SetupDetail direction={setup.direction} text={simLabel} color={colors.text} />
                <SetupDetail direction={setup.direction} text={setup.text('s02SimSlot', { slot: new Intl.NumberFormat(setup.locale).format(sim.slotIndex + 1) })} color={colors.secondary} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </ReadinessRow>
  );
};

const styles = StyleSheet.create({
  rationale: {
    borderRadius: 14,
    gap: 12,
    padding: 12,
  },
  options: {
    gap: 10,
  },
  option: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 14,
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
});
