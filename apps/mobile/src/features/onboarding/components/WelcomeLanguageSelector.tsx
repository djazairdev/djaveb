import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import type { Locale } from '@djaveb/i18n';

type WelcomeLanguageSelectorProps = Readonly<{
  direction: 'rtl' | 'ltr';
  disabled: boolean;
  label: string;
  locale: Locale;
  onChange: (locale: Locale) => void;
  options: ReadonlyArray<Readonly<{ label: string; locale: Locale }>>;
}>;

export const WelcomeLanguageSelector = ({
  direction,
  disabled,
  label,
  locale,
  onChange,
  options,
}: WelcomeLanguageSelectorProps) => {
  const isDark = useColorScheme() !== 'light';
  const textColor = isDark ? '#F5F3FA' : '#292435';
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={[styles.label, { color: textColor, textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{label}</Text>
      <View
        accessibilityLabel={label}
        style={[
          styles.selector,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.86)',
            borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(31,26,42,0.14)',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
          },
        ]}
      >
        {options.map((option) => {
          const isSelected = option.locale === locale;
          return (
            <Pressable
              key={option.locale}
              accessibilityLabel={option.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected, selected: isSelected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.locale)}
              style={({ pressed }) => [
                styles.option,
                isSelected ? styles.selected : undefined,
                pressed ? styles.pressed : undefined,
                disabled ? styles.disabled : undefined,
              ]}
            >
              <Text style={[styles.optionText, { color: isSelected ? '#FFFFFF' : isDark ? '#D3CEDD' : '#595466' }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  label: {
    fontSize: 15,
    fontWeight: '700',
  },
  selector: {
    alignItems: 'stretch',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 4,
    gap: 0,
    padding: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
  },
  option: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 17,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  selected: {
    backgroundColor: '#7C3AED',
  },
  pressed: {
    opacity: 0.84,
  },
  disabled: {
    opacity: 0.58,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
});
