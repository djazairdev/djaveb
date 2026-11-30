import { StyleSheet, Text } from 'react-native';

export const SetupDetail = ({ text, color, direction }: Readonly<{ text: string; color: string; direction: 'rtl' | 'ltr' }>) => (
  <Text accessibilityRole="text" style={[styles.detail, { color, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text}</Text>
);

const styles = StyleSheet.create({
  detail: {
    fontSize: 13,
    lineHeight: 19,
  },
});
