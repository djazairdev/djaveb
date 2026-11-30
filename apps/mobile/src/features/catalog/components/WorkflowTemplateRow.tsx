import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { MaterialDesignIcons, type MaterialDesignIconsIconName } from '@react-native-vector-icons/material-design-icons';

type WorkflowTemplateRowProps = Readonly<{
  description: string;
  direction: 'rtl' | 'ltr';
  iconName: MaterialDesignIconsIconName;
  onPress?: () => void;
  actionLabel?: string;
  name: string;
  status: string;
  variant: 'featured' | 'list';
}>;

export const WorkflowTemplateRow = ({ actionLabel, description, direction, iconName, name, onPress, status, variant }: WorkflowTemplateRowProps) => {
  const isDark = useColorScheme() !== 'light';
  const colors = isDark ? darkColors : lightColors;
  const isFeatured = variant === 'featured';
  const rowDirection = direction === 'rtl' ? styles.reverse : undefined;

  return (
    <Pressable
      accessible
      accessibilityLabel={`${name}. ${description}. ${status}`}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityHint={actionLabel}
      onPress={onPress}
      style={({ pressed }) => [isFeatured ? [styles.featuredCard, { backgroundColor: colors.featured, borderColor: colors.highlightBorder }] : styles.listRow, onPress && pressed ? styles.pressed : undefined]}
    >
      <View style={[styles.row, rowDirection]}>
        <View style={[isFeatured ? styles.featuredIconTile : styles.listIconTile, { backgroundColor: colors.iconSurface }]}>
          <MaterialDesignIcons name={iconName} size={isFeatured ? 32 : 24} color={colors.highlight} />
        </View>
        <View style={[styles.copy, { alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start' }]}>
          <Text style={[isFeatured ? styles.featuredName : styles.name, { color: colors.text, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{name}</Text>
          <Text style={[styles.description, { color: colors.secondary, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{description}</Text>
        </View>
        {!isFeatured ? (
          <Text style={[styles.listStatus, { backgroundColor: colors.statusSurface, borderColor: colors.border, color: colors.secondary, writingDirection: direction }]}>{status}</Text>
        ) : null}
      </View>
      {isFeatured ? (
        <View style={[styles.featuredStatusRow, rowDirection]}>
          <Text style={[styles.featuredStatus, { backgroundColor: colors.statusSurface, borderColor: colors.border, color: colors.secondary, writingDirection: direction }]}>{status}</Text>
          {actionLabel ? <Text style={[styles.actionLabel, { color: colors.highlight, writingDirection: direction }]}>{actionLabel}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
};

const darkColors = {
  border: 'rgba(255,255,255,0.12)',
  featured: 'rgba(255,255,255,0.045)',
  highlight: '#C4B5FD',
  highlightBorder: 'rgba(196,181,253,0.45)',
  iconSurface: 'rgba(124,58,237,0.22)',
  secondary: '#B9B5C4',
  statusSurface: 'rgba(255,255,255,0.08)',
  text: '#F5F3FA',
};

const lightColors = {
  border: 'rgba(31,26,42,0.12)',
  featured: 'rgba(124,58,237,0.05)',
  highlight: '#6D28D9',
  highlightBorder: 'rgba(109,40,217,0.35)',
  iconSurface: 'rgba(124,58,237,0.10)',
  secondary: '#595466',
  statusSurface: 'rgba(31,26,42,0.05)',
  text: '#1F1A2A',
};

const styles = StyleSheet.create({
  copy: {
    flex: 1,
    gap: 3,
  },
  description: {
    fontSize: 14,
    lineHeight: 18,
    writingDirection: 'auto',
  },
  featuredCard: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
    padding: 16,
  },
  featuredIconTile: {
    alignItems: 'center',
    borderRadius: 16,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  featuredName: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 25,
    writingDirection: 'auto',
  },
  featuredStatus: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 13,
    fontWeight: '600',
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 5,
    textAlign: 'center',
  },
  featuredStatusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 32,
  },
  listIconTile: {
    alignItems: 'center',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  listRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 76,
    paddingHorizontal: 8,
    paddingVertical: 9,
  },
  listStatus: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    fontWeight: '600',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 5,
    textAlign: 'center',
  },
  name: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 19,
    writingDirection: 'auto',
  },
  actionLabel: { fontSize: 13, fontWeight: '700', writingDirection: 'auto' },
  pressed: { opacity: 0.72 },
  reverse: {
    flexDirection: 'row-reverse',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
});
