import { StyleSheet, Text, TextInput, View } from 'react-native';
import { translateMobileGateway, type Locale, type MobileGatewayMessageKey } from '@djaveb/i18n';
import { useManagedGateway } from '../managed-gateway-hooks';
import type { SetupColors } from '../types';
import { ReadinessRow, type ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';

type ManagedGatewayPanelProps = Readonly<{
  locale: Locale;
  direction: 'rtl' | 'ltr';
  colors: SetupColors;
}>;

export const ManagedGatewayPanel = ({ locale, direction, colors }: ManagedGatewayPanelProps) => {
  const gateway = useManagedGateway(locale);
  const status = gateway.status;
  const translate = (key: Parameters<typeof translateMobileGateway>[1]) => translateMobileGateway(locale, key);
  const blockedByPermission = status?.phoneStatePermission !== 'granted' ||
    status?.sendSmsPermission !== 'granted' || status?.notificationPermission !== 'granted';
  const readinessMessage = !status
    ? translate('gatewayUnavailable')
    : status.isRunning
      ? status.isConnected ? translate('connectedStatus') : translate('reconnectingStatus')
      : status.hasCredential
        ? translate('stoppedStatus')
        : translate('gatewayUnavailable');
  const readinessTone: ReadinessTone = status?.isConnected
    ? 'success'
    : status?.isRunning
      ? 'checking'
      : status?.hasCredential
        ? 'action'
        : 'muted';
  const blockingMessage: MobileGatewayMessageKey | null = !status
    ? null
    : status.phoneStatePermission !== 'granted'
      ? 'phonePermissionRequired'
      : status.sendSmsPermission !== 'granted'
        ? 'smsPermissionRequired'
        : status.notificationPermission !== 'granted'
          ? 'notificationPermissionRequired'
          : status.selectedSimSlot !== 0 || !status.selectedSubscriptionActive
            ? 'selectFirstSim'
            : !status.isDjezzyCarrier
              ? 'wrongCarrier'
              : null;
  const operationPending = gateway.operation !== 'idle';
  const inputStyle = [styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, textAlign: direction === 'rtl' ? 'right' as const : 'left' as const }];

  return (
    <ReadinessRow
      direction={direction}
      label={translate('title')}
      status={readinessMessage}
      tone={readinessTone}
      actionLabel={gateway.operation === 'idle' ? translate('refresh') : undefined}
      onAction={gateway.operation === 'idle' ? () => void gateway.refresh() : undefined}
      actionDisabled={operationPending}
    >
      <View style={styles.content}>
        <SetupDetail direction={direction} text={translate('introduction')} color={colors.secondary} />
        {status?.hasCredential ? (
          <View style={styles.details}>
            {blockingMessage ? <SetupDetail direction={direction} text={translate(blockingMessage)} color={colors.secondary} /> : null}
            <SetupDetail direction={direction} text={translate('smsCostNotice')} color={colors.secondary} />
            <SetupDetail direction={direction} text={translate('messagesArePersisted')} color={colors.secondary} />
            {gateway.notice ? <SetupDetail direction={direction} text={translate(gateway.notice)} color={gateway.noticeIsError ? '#BE123C' : colors.secondary} /> : null}
            {!status.isRunning ? (
              <SetupActionButton
                label={translate(blockedByPermission ? 'requestPermissionsAction' : 'startAction')}
                direction={direction}
                disabled={operationPending}
                onPress={() => void gateway.start()}
              />
            ) : (
              <>
                {blockedByPermission ? (
                  <SetupActionButton
                    label={translate('requestPermissionsAction')}
                    direction={direction}
                    disabled={operationPending}
                    onPress={() => void gateway.requestPermissions()}
                  />
                ) : null}
                <SetupActionButton
                  label={translate('stopAction')}
                  direction={direction}
                  variant="secondary"
                  disabled={operationPending}
                  onPress={() => void gateway.stop()}
                />
              </>
            )}
            <SetupActionButton
              label={translate('forgetAction')}
              direction={direction}
              variant="secondary"
              disabled={operationPending}
              onPress={() => void gateway.forget()}
            />
          </View>
        ) : (
          <View style={styles.details}>
            <Text style={[styles.label, { color: colors.text, textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{translate('pairingTokenLabel')}</Text>
            <TextInput
              accessibilityLabel={translate('pairingTokenLabel')}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={gateway.setPairingToken}
              secureTextEntry
              style={inputStyle}
              value={gateway.pairingToken}
            />
            <Text style={[styles.label, { color: colors.text, textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{translate('displayNameLabel')}</Text>
            <TextInput
              accessibilityLabel={translate('displayNameLabel')}
              autoCapitalize="words"
              onChangeText={gateway.setDisplayName}
              style={inputStyle}
              value={gateway.displayName}
            />
            {gateway.notice ? <SetupDetail direction={direction} text={translate(gateway.notice)} color={gateway.noticeIsError ? '#BE123C' : colors.secondary} /> : null}
            <SetupDetail direction={direction} text={translate('smsCostNotice')} color={colors.secondary} />
            <SetupDetail direction={direction} text={translate('messagesArePersisted')} color={colors.secondary} />
            <SetupActionButton
              label={translate('enrollAction')}
              direction={direction}
              disabled={operationPending}
              onPress={() => void gateway.enroll()}
            />
          </View>
        )}
      </View>
    </ReadinessRow>
  );
};

const styles = StyleSheet.create({
  content: {
    gap: 12,
  },
  details: {
    gap: 10,
  },
  input: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 15,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    writingDirection: 'ltr',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
});
