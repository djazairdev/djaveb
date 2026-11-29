import { StyleSheet, Text, View, useColorScheme } from 'react-native';

type WelcomeInfoCardProps = Readonly<{
  direction: 'rtl' | 'ltr';
  text: string;
}>;

export const WelcomeInfoCard = ({ direction, text }: WelcomeInfoCardProps) => {
  const isDark = useColorScheme() !== 'light';
  return (
    <View style={[
      styles.card,
      {
        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.86)',
        borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(31,26,42,0.14)',
        borderTopColor: isDark ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.95)',
      },
    ]}>
      <Text style={[
        styles.copy,
        {
          color: isDark ? '#F5F3FA' : '#292435',
          textAlign: direction === 'rtl' ? 'right' : 'left',
          writingDirection: direction,
        },
      ]}>{text}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 18,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 5,
  },
  copy: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 25,
  },
});
