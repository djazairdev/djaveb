import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

type SetupActionButtonProps = Readonly<{
  label: string;
  direction: 'rtl' | 'ltr';
  onPress: () => void;
  disabled?: boolean;
}>;

export const SetupActionButton = ({ label, direction, onPress, disabled = false }: SetupActionButtonProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.action, direction === 'rtl' ? styles.reverse : undefined, pressed ? styles.pressed : undefined, disabled ? styles.disabled : undefined]}
  >
    {disabled ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={[styles.actionText, { writingDirection: direction }]}>{label}</Text>}
  </Pressable>
);

const styles = StyleSheet.create({
  action: {
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: '#7C3AED',
    borderRadius: 16,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: 18,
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
  pressed: {
    backgroundColor: '#6D28D9',
  },
  disabled: {
    opacity: 0.55,
  },
});
