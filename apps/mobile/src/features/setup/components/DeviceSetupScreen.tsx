import { useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import type { Locale, MessageKey } from '@djaveb/i18n';
import { canContinueToTemplateCatalog, getSetupPrimaryAction, type CatalogContinuationState } from '../../../lib/navigation-state';

import { ApiReachabilityRow } from './ApiReachabilityRow';
import { AudioEvidenceRows } from './AudioEvidenceRows';
import { LocaleSelector } from './LocaleSelector';
import type { ReadinessTone } from './ReadinessRow';
import { SetupActionButton } from './SetupActionButton';
import { SetupDetail } from './SetupDetail';
import { ShizukuReadinessRows } from './ShizukuReadinessRows';
import { ShizukuIdentityProbeRow } from './ShizukuIdentityProbeRow';
import { SimReadinessRow } from './SimReadinessRow';
import { TelephonyReadinessRow } from './TelephonyReadinessRow';
import { ManagedGatewayPanel } from './ManagedGatewayPanel';
import { CallControlReadinessRow } from './CallControlReadinessRow';
import { useDeviceReadiness } from '../hooks';
import type { SetupColors } from '../types';

type DeviceSetupScreenProps = Readonly<{
  changeLocale: (locale: Locale) => Promise<boolean>;
  locale: Locale;
  localeSaveFailed: boolean;
  onContinueToCatalog: (checks: CatalogContinuationState) => void;
}>;

const localeOptions: ReadonlyArray<Readonly<{ locale: Locale; labelKey: 'languageArabic' | 'languageFrench' | 'languageEnglish' }>> = [
  { locale: 'ar', labelKey: 'languageArabic' },
  { locale: 'fr', labelKey: 'languageFrench' },
  { locale: 'en', labelKey: 'languageEnglish' },
];

export const DeviceSetupScreen = ({ changeLocale, locale, localeSaveFailed, onContinueToCatalog }: DeviceSetupScreenProps) => {
  const setup = useDeviceReadiness(locale, changeLocale, localeSaveFailed);
  const [externalActionFailed, setExternalActionFailed] = useState(false);
  const isDark = useColorScheme() !== 'light';
  const colors: SetupColors = isDark ? darkColors : lightColors;
  const nativeUnavailable = setup.nativeCheckState !== 'ready' || !setup.readiness;
  const nativeTone: ReadinessTone = setup.nativeCheckState === 'checking'
    ? 'checking'
    : setup.nativeCheckState === 'ready'
      ? 'muted'
      : 'error';
  const nativeStatusKey: MessageKey = setup.nativeCheckState === 'checking'
    ? 's02Checking'
    : setup.nativeCheckState === 'timeout'
      ? 's02RetryableError'
      : 's02Unknown';
  const catalogContinuationState: CatalogContinuationState = {
    nativeCheck: setup.nativeCheckState,
    apiCheck: setup.apiReachability,
  };
  const canOpenCatalog = canContinueToTemplateCatalog(catalogContinuationState);
  const primaryAction = getSetupPrimaryAction(catalogContinuationState);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" accessibilityLabel={setup.text('s02Title')}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text, textAlign: setup.direction === 'rtl' ? 'right' : 'left' }]}>{setup.text('s02Title')}</Text>
          <Text style={[styles.subtitle, { color: colors.secondary, textAlign: setup.direction === 'rtl' ? 'right' : 'left', writingDirection: setup.direction }]}>{setup.text('s02Subtitle')}</Text>
          <View style={[styles.guard, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[styles.guardText, { color: colors.secondary, textAlign: setup.direction === 'rtl' ? 'right' : 'left', writingDirection: setup.direction }]}>{setup.text('s02CallGuard')}</Text>
          </View>
        </View>

        <LocaleSelector
          direction={setup.direction}
          label={setup.text('s02LocaleLabel')}
          locale={setup.locale}
          onChange={(nextLocale) => void setup.changeLocale(nextLocale)}
          options={localeOptions.map((option) => ({ locale: option.locale, label: setup.text(option.labelKey) }))}
        />
        {setup.localeSaveFailed ? <SetupDetail direction={setup.direction} text={setup.text('s02LocaleSaveError')} color={colors.secondary} /> : null}
        {externalActionFailed ? <SetupDetail direction={setup.direction} text={setup.text('s02ExternalActionError')} color={colors.secondary} /> : null}

        <View style={styles.list}>
          <CallControlReadinessRow setup={setup} colors={colors} />
          <ShizukuReadinessRows
            setup={setup}
            colors={colors}
            isUnavailable={nativeUnavailable}
            unavailableStatus={setup.text(nativeStatusKey)}
            unavailableTone={nativeTone}
            onExternalActionFailure={() => setExternalActionFailed(true)}
          />
          <ShizukuIdentityProbeRow setup={setup} colors={colors} />
          <TelephonyReadinessRow
            setup={setup}
            colors={colors}
            isUnavailable={nativeUnavailable}
            unavailableStatus={setup.text(nativeStatusKey)}
            unavailableTone={nativeTone}
          />
          <SimReadinessRow
            setup={setup}
            colors={colors}
            isUnavailable={nativeUnavailable}
            unavailableStatus={setup.text(nativeStatusKey)}
            unavailableTone={nativeTone}
          />
          <ManagedGatewayPanel locale={setup.locale} direction={setup.direction} colors={colors} />
          <AudioEvidenceRows setup={setup} colors={colors} />
          <ApiReachabilityRow setup={setup} colors={colors} />
        </View>

        <SetupActionButton
          label={setup.text('s02ActionRecheck')}
          direction={setup.direction}
          variant={primaryAction === 'recheck' ? 'primary' : 'secondary'}
          disabled={setup.nativeCheckState === 'checking' || setup.apiReachability === 'checking' || setup.permissionActionState === 'checking' || setup.simSelectionPending}
          onPress={() => void setup.refresh()}
        />
        {__DEV__ ? (
          <SetupActionButton
            label={setup.text('s02ActionDebugCallTest')}
            direction={setup.direction}
            variant="secondary"
            disabled={setup.permissionActionState === 'checking'}
            onPress={() => void setup.openCallControlDebugTest()}
          />
        ) : null}
        {canOpenCatalog ? (
          <SetupActionButton
            label={setup.text('s02ActionCatalog')}
            direction={setup.direction}
            variant="primary"
            onPress={() => onContinueToCatalog(catalogContinuationState)}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const darkColors: SetupColors = {
  canvas: '#0B0D10',
  surface: 'rgba(255,255,255,0.06)',
  border: 'rgba(255,255,255,0.10)',
  text: '#F5F3FA',
  secondary: '#B9B5C4',
};

const lightColors: SetupColors = {
  canvas: '#F6F4FA',
  surface: 'rgba(255,255,255,0.88)',
  border: 'rgba(31,26,42,0.12)',
  text: '#1F1A2A',
  secondary: '#595466',
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    gap: 20,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 32,
  },
  header: {
    gap: 10,
  },
  title: {
    fontSize: 29,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
  },
  guard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  guardText: {
    fontSize: 13,
    lineHeight: 19,
  },
  list: {
    gap: 10,
  },
});
