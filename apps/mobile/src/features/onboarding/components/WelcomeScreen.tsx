import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { getDirection, translate, type Locale, type MessageKey } from '@djaveb/i18n';

import { WelcomeInfoCard } from './WelcomeInfoCard';
import { WelcomeLanguageSelector } from './WelcomeLanguageSelector';

type WelcomeScreenProps = Readonly<{
  isLocaleRecovery: boolean;
  isSavingLocale: boolean;
  locale: Locale;
  localeSaveFailed: boolean;
  onContinue: () => void;
  onLocaleChange: (locale: Locale) => void;
  onRetryLocaleLoad: () => void;
}>;

const languageOptions: ReadonlyArray<Readonly<{ locale: Locale; labelKey: 'languageArabic' | 'languageFrench' | 'languageEnglish' }>> = [
  { locale: 'ar', labelKey: 'languageArabic' },
  { locale: 'fr', labelKey: 'languageFrench' },
  { locale: 'en', labelKey: 'languageEnglish' },
];

export const WelcomeScreen = ({
  isLocaleRecovery,
  isSavingLocale,
  locale,
  localeSaveFailed,
  onContinue,
  onLocaleChange,
  onRetryLocaleLoad,
}: WelcomeScreenProps) => {
  const isDark = useColorScheme() !== 'light';
  const direction = getDirection(locale);
  const text = (key: MessageKey) => translate(locale, key);
  const textColor = isDark ? '#F5F3FA' : '#1F1A2A';
  const continueDisabled = isLocaleRecovery || isSavingLocale;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0B0D10' : '#F6F4FA' }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brand}>
          <Text style={[styles.brandText, { color: textColor }]}>{text('appName')}</Text>
        </View>
        <View style={styles.introduction}>
          <Text accessibilityRole="header" style={[styles.title, { color: textColor, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s01Title')}</Text>
          <Text style={[styles.subtitle, { color: isDark ? '#C8C3D0' : '#595466', textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s01Introduction')}</Text>
        </View>
        <WelcomeInfoCard direction={direction} text={text('s01CarrierNotice')} />
        <View style={styles.languageBlock}>
          <WelcomeLanguageSelector
            direction={direction}
            disabled={isSavingLocale}
            label={text('s01LanguageLabel')}
            locale={locale}
            onChange={onLocaleChange}
            options={languageOptions.map((option) => ({
              locale: option.locale,
              label: translate(locale, option.labelKey),
            }))}
          />
          {isLocaleRecovery ? <WelcomeNotice direction={direction} text={text('s01LocaleLoadError')} /> : null}
          {localeSaveFailed ? <WelcomeNotice direction={direction} text={text('s01LocaleSaveError')} /> : null}
          {isLocaleRecovery ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('s01LocaleRetry')}
              accessibilityState={{ disabled: isSavingLocale }}
              disabled={isSavingLocale}
              onPress={onRetryLocaleLoad}
              style={({ pressed }) => [styles.retry, pressed ? styles.retryPressed : undefined]}
            >
              <Text style={styles.retryText}>{text('s01LocaleRetry')}</Text>
            </Pressable>
          ) : null}
        </View>
        <WelcomeInfoCard direction={direction} text={text('s01NoAccount')} />
        <View style={styles.bottomAction}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={text('s01Continue')}
            accessibilityState={{ disabled: continueDisabled }}
            disabled={continueDisabled}
            onPress={onContinue}
            style={({ pressed }) => [styles.continueButton, pressed ? styles.continuePressed : undefined, continueDisabled ? styles.continueDisabled : undefined]}
          >
            <Text style={[styles.continueText, { writingDirection: direction }]}>{text('s01Continue')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const WelcomeNotice = ({ direction, text }: Readonly<{ direction: 'rtl' | 'ltr'; text: string }>) => (
  <Text accessibilityRole="alert" style={[styles.notice, { textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text}</Text>
);

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    gap: 20,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 48,
  },
  brand: {
    alignItems: 'center',
    paddingTop: 4,
  },
  brandText: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  introduction: {
    gap: 12,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.4,
    lineHeight: 39,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 25,
  },
  languageBlock: {
    gap: 10,
  },
  notice: {
    color: '#FCA5A5',
    fontSize: 14,
    lineHeight: 21,
  },
  retry: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 10,
  },
  retryPressed: {
    opacity: 0.75,
  },
  retryText: {
    color: '#C4B5FD',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomAction: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: 8,
  },
  continueButton: {
    alignItems: 'center',
    backgroundColor: '#7C3AED',
    borderRadius: 19,
    justifyContent: 'center',
    minHeight: 56,
    paddingHorizontal: 18,
    paddingVertical: 12,
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 6,
  },
  continuePressed: {
    backgroundColor: '#6D28D9',
  },
  continueDisabled: {
    opacity: 0.55,
  },
  continueText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
});
