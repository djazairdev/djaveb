import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme } from 'react-native';

type SetupActionButtonProps = Readonly<{
  label: string;
  direction: 'rtl' | 'ltr';
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
}>;

export const SetupActionButton = ({ label, direction, onPress, disabled = false, variant = 'primary' }: SetupActionButtonProps) => {
  const isDark = useColorScheme() !== 'light';
  const isPrimary = variant === 'primary';
  const secondaryColors = isDark ? darkSecondaryColors : lightSecondaryColors;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        isPrimary ? styles.primary : styles.secondary,
        !isPrimary ? { backgroundColor: secondaryColors.background, borderColor: secondaryColors.border } : undefined,
        direction === 'rtl' ? styles.reverse : undefined,
        pressed ? (isPrimary ? styles.primaryPressed : styles.secondaryPressed) : undefined,
        disabled ? styles.disabled : undefined,
      ]}
    >
      {disabled
        ? <ActivityIndicator color={isPrimary ? '#FFFFFF' : secondaryColors.text} size="small" />
        : <Text style={[styles.actionText, { color: isPrimary ? '#FFFFFF' : secondaryColors.text, writingDirection: direction }]}>{label}</Text>}
    </Pressable>
  );
};

const darkSecondaryColors = {
  background: 'rgba(255,255,255,0.06)',
  border: 'rgba(255,255,255,0.14)',
  text: '#D6C5FF',
};

const lightSecondaryColors = {
  background: 'rgba(255,255,255,0.88)',
  border: 'rgba(31,26,42,0.16)',
  text: '#5B21B6',
};

const styles = StyleSheet.create({
  action: {
    alignItems: 'center',
    alignSelf: 'stretch',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: 18,
  },
  primary: {
    backgroundColor: '#7C3AED',
    borderColor: '#7C3AED',
  },
  secondary: {
    borderColor: 'transparent',
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
  primaryPressed: {
    backgroundColor: '#6D28D9',
  },
  secondaryPressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.55,
  },
});
