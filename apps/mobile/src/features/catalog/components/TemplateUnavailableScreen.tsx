import { useEffect, useState } from 'react';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { getDirection, translate, type Locale, type MessageKey } from '@djaveb/i18n';
import { DjavebBridge } from '../../../../modules/djaveb-bridge/index.ts';
import { templateUnavailableActions } from '../../../lib/navigation-state.ts';

type TemplateUnavailableScreenProps = Readonly<{
  locale: Locale;
  onBackToCatalog: () => void;
}>;

export const TemplateUnavailableScreen = ({ locale, onBackToCatalog }: TemplateUnavailableScreenProps) => {
  const direction = getDirection(locale);
  const isRtl = direction === 'rtl';
  const isDark = useColorScheme() !== 'light';
  const colors = isDark ? darkColors : lightColors;
  const text = (key: MessageKey) => translate(locale, key);
  const [bottomInset, setBottomInset] = useState<number | null>(null);
  const [insetUnavailable, setInsetUnavailable] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void DjavebBridge.getSystemBottomInsetDp().then(
      (inset) => {
        if (isCurrent && typeof inset === 'number' && Number.isFinite(inset) && inset >= 0) setBottomInset(inset);
        else if (isCurrent) setInsetUnavailable(true);
      },
      () => {
        if (isCurrent) setInsetUnavailable(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 20 + (bottomInset ?? 64) }]}>
        <View style={[styles.topBar, isRtl ? styles.reverse : undefined]}>
          <Text style={[styles.brand, { color: colors.text }]}>{text('appName')}</Text>
          <Text style={[styles.step, { color: colors.secondary, writingDirection: direction }]}>{text('s07Step')}</Text>
        </View>

        <View style={[styles.heading, { alignItems: isRtl ? 'flex-end' : 'flex-start' }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07Title')}</Text>
          <Text style={[styles.subtitle, { color: colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07Subtitle')}</Text>
        </View>

        {insetUnavailable ? <Text accessibilityRole="alert" style={[styles.insetWarning, { color: colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07InsetsUnavailable')}</Text> : null}

        <View accessibilityRole="alert" style={[styles.statusCard, isRtl ? styles.reverse : undefined, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialDesignIcons name="phone-cancel-outline" size={26} color={colors.warning} />
          <View style={styles.statusCopy}>
            <Text style={[styles.statusTitle, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07UnavailableTitle')}</Text>
            <Text style={[styles.body, { color: colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07UnavailableBody')}</Text>
          </View>
        </View>

        <View style={[styles.checkCard, isRtl ? styles.reverse : undefined, { backgroundColor: colors.notice, borderColor: colors.border }]}>
          <MaterialDesignIcons name="check-circle-outline" size={22} color={colors.success} />
          <Text style={[styles.body, styles.checkCopy, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: direction }]}>{text('s07LocalCheck')}</Text>
        </View>

        {templateUnavailableActions.map((action) => (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={text('s07BackToCatalog')}
            onPress={onBackToCatalog}
            style={({ pressed }) => [styles.backButton, { backgroundColor: colors.highlight }, pressed ? styles.pressed : undefined]}
          >
            <Text style={[styles.backText, { color: isDark ? '#1F1A2A' : '#FFFFFF', writingDirection: direction }]}>{text('s07BackToCatalog')}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

const darkColors = {
  border: 'rgba(255,255,255,0.10)',
  canvas: '#0B0D10',
  highlight: '#C4B5FD',
  secondary: '#B9B5C4',
  success: '#86EFAC',
  surface: 'rgba(255,255,255,0.06)',
  text: '#F5F3FA',
  warning: '#FBBF24',
  notice: 'rgba(134,239,172,0.08)',
};

const lightColors = {
  border: 'rgba(31,26,42,0.12)',
  canvas: '#F6F4FA',
  highlight: '#6D28D9',
  secondary: '#595466',
  success: '#15803D',
  surface: 'rgba(255,255,255,0.88)',
  text: '#1F1A2A',
  warning: '#B45309',
  notice: '#F0FDF4',
};

const styles = StyleSheet.create({
  backButton: { alignItems: 'center', borderRadius: 16, justifyContent: 'center', minHeight: 52, paddingHorizontal: 18 },
  backText: { fontSize: 15, fontWeight: '800', textAlign: 'center', writingDirection: 'auto' },
  body: { fontSize: 15, lineHeight: 22, writingDirection: 'auto' },
  brand: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  checkCard: { alignItems: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 12, padding: 16 },
  checkCopy: { flex: 1, fontWeight: '600' },
  content: { flexGrow: 1, gap: 20, paddingHorizontal: 20, paddingTop: 12 },
  heading: { gap: 8 },
  insetWarning: { fontSize: 13, lineHeight: 18, writingDirection: 'auto' },
  pressed: { opacity: 0.72 },
  reverse: { flexDirection: 'row-reverse' },
  safeArea: { flex: 1 },
  statusCard: { alignItems: 'flex-start', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 14, padding: 18 },
  statusCopy: { flex: 1, gap: 8 },
  statusTitle: { fontSize: 17, fontWeight: '800', lineHeight: 23, writingDirection: 'auto' },
  step: { fontSize: 13, fontWeight: '700', writingDirection: 'auto' },
  subtitle: { fontSize: 15, lineHeight: 22, writingDirection: 'auto' },
  title: { fontSize: 27, fontWeight: '800', lineHeight: 34, writingDirection: 'auto' },
  topBar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 48 },
});
