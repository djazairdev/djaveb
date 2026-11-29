import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import type { Locale } from '@djaveb/i18n';

type LocaleSelectorProps = Readonly<{
  direction: 'rtl' | 'ltr';
  label: string;
  locale: Locale;
  onChange: (locale: Locale) => void;
  options: ReadonlyArray<Readonly<{ label: string; locale: Locale }>>;
}>;

export const LocaleSelector = ({ direction, label, locale, onChange, options }: LocaleSelectorProps) => {
  const isDark = useColorScheme() !== 'light';
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={[styles.label, { color: isDark ? '#B9B5C4' : '#595466', textAlign: direction === 'rtl' ? 'right' : 'left' }]}>{label}</Text>
      <View style={[styles.options, direction === 'rtl' ? styles.reverse : undefined]}>
        {options.map((option) => {
          const selected = option.locale === locale;
          return (
            <Pressable
              key={option.locale}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(option.locale)}
              style={[styles.option, { borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(31,26,42,0.16)' }, selected ? styles.selected : undefined]}
            >
              <Text style={[styles.optionText, { color: selected ? (isDark ? '#F5F3FA' : '#6D28D9') : isDark ? '#B9B5C4' : '#595466' }]}>{option.label}</Text>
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
    fontSize: 13,
    fontWeight: '700',
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
  option: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 88,
    paddingHorizontal: 14,
  },
  selected: {
    backgroundColor: 'rgba(124,58,237,0.2)',
    borderColor: '#C4B5FD',
  },
  optionText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
