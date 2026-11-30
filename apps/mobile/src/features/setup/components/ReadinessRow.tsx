import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

export type ReadinessTone = 'success' | 'action' | 'error' | 'muted' | 'checking';

type ReadinessRowProps = Readonly<{
  direction: 'rtl' | 'ltr';
  label: string;
  status: string;
  tone: ReadinessTone;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  children?: ReactNode;
}>;

const darkToneColors: Record<ReadinessTone, string> = {
  success: '#2DD4BF', action: '#C4B5FD', error: '#FDA4AF', muted: '#B9B5C4', checking: '#C4B5FD',
};

const lightToneColors: Record<ReadinessTone, string> = {
  success: '#0F766E', action: '#6D28D9', error: '#BE123C', muted: '#595466', checking: '#6D28D9',
};

export const ReadinessRow = (props: ReadinessRowProps) => {
  const isDark = useColorScheme() !== 'light';
  const toneColors = isDark ? darkToneColors : lightToneColors;
  const {
  direction,
  label,
  status,
  tone,
  actionLabel,
  onAction,
  actionDisabled = false,
  children,
  } = props;
  return (
  <View style={[styles.card, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.88)', borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(31,26,42,0.12)' }]}>
    <View style={[styles.heading, direction === 'rtl' ? styles.reverse : undefined]}>
      <View style={styles.headingText}>
        <Text accessibilityRole="header" style={[styles.label, { color: isDark ? '#F5F3FA' : '#1F1A2A', textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{label}</Text>
        <View style={[styles.statusLine, direction === 'rtl' ? styles.reverse : undefined]}>
          <Text accessibilityLabel={status} style={[styles.statusMark, { color: toneColors[tone] }]}>
            {tone === 'success' ? '✓' : tone === 'checking' ? '•' : '!' }
          </Text>
          <Text accessibilityLiveRegion="polite" style={[styles.status, { color: toneColors[tone], textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{status}</Text>
        </View>
      </View>
    </View>
    {children}
    {actionLabel && onAction ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        accessibilityState={{ disabled: actionDisabled }}
        disabled={actionDisabled}
        onPress={onAction}
        style={({ pressed }) => [styles.action, direction === 'rtl' ? styles.reverse : undefined, pressed && !actionDisabled ? styles.pressed : undefined, actionDisabled ? styles.disabled : undefined]}
      >
        <Text style={[styles.actionText, { color: isDark ? '#C4B5FD' : '#6D28D9', writingDirection: direction }]}>{actionLabel}</Text>
      </Pressable>
    ) : null}
  </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
    padding: 16,
  },
  heading: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
  headingText: {
    flex: 1,
    gap: 8,
  },
  label: {
    color: '#F5F3FA',
    fontSize: 16,
    fontWeight: '700',
    writingDirection: 'auto',
  },
  statusLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  statusMark: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    width: 20,
  },
  status: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    writingDirection: 'auto',
  },
  action: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(124,58,237,0.18)',
    borderColor: 'rgba(196,181,253,0.28)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
  },
  actionText: {
    color: '#C4B5FD',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  pressed: {
    backgroundColor: 'rgba(124,58,237,0.34)',
  },
  disabled: {
    opacity: 0.45,
  },
});
