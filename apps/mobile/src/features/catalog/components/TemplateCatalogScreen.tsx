import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { MaterialDesignIcons, type MaterialDesignIconsIconName } from '@react-native-vector-icons/material-design-icons';
import { getDirection, translate, type Locale, type MessageKey } from '@djaveb/i18n';
import type { WorkflowTemplateCatalogResponse } from '@djaveb/api-client';

import { useWorkflowTemplateCatalog } from '../hooks';
import { WorkflowTemplateRow } from './WorkflowTemplateRow';

type TemplateId = WorkflowTemplateCatalogResponse['templates'][number]['template']['id'];

type TemplateCatalogScreenProps = Readonly<{
  locale: Locale;
  onBackToSetup: () => void;
  onOpenOrderTemplate: (template: WorkflowTemplateCatalogResponse['templates'][number]) => void;
}>;

const templateIcons: Readonly<Record<TemplateId, MaterialDesignIconsIconName>> = {
  'order-confirmation': 'cart-outline',
  'appointment-confirmation': 'calendar-check-outline',
  'delivery-coordination': 'truck-outline',
  'customer-satisfaction': 'star-outline',
};

export const TemplateCatalogScreen = ({ locale, onBackToSetup, onOpenOrderTemplate }: TemplateCatalogScreenProps) => {
  const { retry, state } = useWorkflowTemplateCatalog();
  const direction = getDirection(locale);
  const isDark = useColorScheme() !== 'light';
  const colors = isDark ? darkColors : lightColors;
  const text = (key: MessageKey, values?: Readonly<Record<string, string>>) => translate(locale, key, values);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.topBar, direction === 'rtl' ? styles.reverse : undefined]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={text('s05BackToSetup')}
            onPress={onBackToSetup}
            style={({ pressed }) => [styles.backButton, direction === 'rtl' ? styles.reverse : undefined, pressed ? styles.pressed : undefined]}
          >
            <MaterialDesignIcons name={direction === 'rtl' ? 'chevron-right' : 'chevron-left'} size={26} color={colors.text} />
            <Text style={[styles.backLabel, { color: colors.text, writingDirection: direction }]}>{text('s05BackToSetup')}</Text>
          </Pressable>
          <Text style={[styles.brand, { color: colors.text }]}>{text('appName')}</Text>
        </View>

        <View style={[styles.heading, { alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start' }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s05Title')}</Text>
          <Text style={[styles.subtitle, { color: colors.secondary, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s05Subtitle')}</Text>
        </View>

        {state.status === 'loading' ? (
          <View accessibilityRole="progressbar" accessibilityLabel={text('s05Loading')} style={[styles.messagePanel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <ActivityIndicator color={colors.highlight} />
            <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.secondary, writingDirection: direction }]}>{text('s05Loading')}</Text>
          </View>
        ) : null}

        {state.status === 'error' ? (
          <View style={[styles.errorPanel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text accessibilityRole="alert" style={[styles.message, { color: colors.error, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s05LoadError')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('s05Retry')}
              onPress={retry}
              style={({ pressed }) => [styles.retryButton, direction === 'rtl' ? styles.reverse : undefined, pressed ? styles.pressed : undefined]}
            >
              <MaterialDesignIcons name="refresh" size={20} color={colors.highlight} />
              <Text style={[styles.retryText, { color: colors.highlight, writingDirection: direction }]}>{text('s05Retry')}</Text>
            </Pressable>
          </View>
        ) : null}

        {state.status === 'ready' ? (
          <>
            <View style={[styles.allowancePanel, direction === 'rtl' ? styles.reverse : undefined, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <MaterialDesignIcons name="credit-card-clock-outline" size={25} color={colors.highlight} />
              <Text style={[styles.allowanceText, { color: colors.text, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>
                {state.catalog.trialAllowance.status === 'available'
                  ? text('s05AllowanceRemaining', { remaining: new Intl.NumberFormat(locale).format(state.catalog.trialAllowance.remainingCalls) })
                  : text('s05AllowanceUnavailable')}
              </Text>
            </View>
            <Text style={[styles.callingNotice, { color: colors.secondary, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s05CallingUnavailable')}</Text>
            {state.catalog.templates.length === 0 ? (
              <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.secondary, textAlign: direction === 'rtl' ? 'right' : 'left', writingDirection: direction }]}>{text('s05Empty')}</Text>
            ) : (
              <>
                <WorkflowTemplateRow
                  description={text(state.catalog.templates[0].template.descriptionKey)}
                  direction={direction}
                  iconName={templateIcons[state.catalog.templates[0].template.id]}
                  name={text(state.catalog.templates[0].template.nameKey)}
                  onPress={state.catalog.templates[0].template.id === 'order-confirmation' ? () => onOpenOrderTemplate(state.catalog.templates[0]) : undefined}
                  actionLabel={state.catalog.templates[0].template.id === 'order-confirmation' ? text('s06OpenForm') : undefined}
                  status={text(state.catalog.templates[0].availability.status === 'available' ? 's05Available' : 's05Unavailable')}
                  variant="featured"
                />
                <View style={styles.templateList}>
                  {state.catalog.templates.slice(1).map(({ template, availability }, index, templates) => (
                    <View key={`${template.id}:${template.version}`}>
                      <WorkflowTemplateRow
                        description={text(template.descriptionKey)}
                        direction={direction}
                        iconName={templateIcons[template.id]}
                        name={text(template.nameKey)}
                        status={text(availability.status === 'available' ? 's05Available' : 's05Unavailable')}
                        variant="list"
                      />
                      {index < templates.length - 1 ? <View style={[styles.separator, { backgroundColor: colors.border }]} /> : null}
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const darkColors = {
  border: 'rgba(255,255,255,0.10)',
  canvas: '#0B0D10',
  error: '#FDA4AF',
  highlight: '#C4B5FD',
  secondary: '#B9B5C4',
  surface: 'rgba(255,255,255,0.06)',
  text: '#F5F3FA',
};

const lightColors = {
  border: 'rgba(31,26,42,0.12)',
  canvas: '#F6F4FA',
  error: '#BE123C',
  highlight: '#6D28D9',
  secondary: '#595466',
  surface: 'rgba(255,255,255,0.88)',
  text: '#1F1A2A',
};

const styles = StyleSheet.create({
  allowancePanel: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  allowanceText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 21,
    writingDirection: 'auto',
  },
  backButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 4,
  },
  backLabel: {
    fontSize: 14,
    fontWeight: '600',
    writingDirection: 'auto',
  },
  brand: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  callingNotice: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: -14,
    writingDirection: 'auto',
  },
  content: {
    gap: 14,
    paddingBottom: 20,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  errorPanel: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
    padding: 16,
  },
  heading: {
    gap: 6,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    writingDirection: 'auto',
  },
  messagePanel: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    minHeight: 64,
    padding: 16,
  },
  pressed: {
    opacity: 0.72,
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
  retryButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 8,
  },
  retryText: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  safeArea: {
    flex: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 8,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 23,
    writingDirection: 'auto',
  },
  templateList: {
    paddingHorizontal: 4,
  },
  title: {
    fontSize: 29,
    fontWeight: '800',
    letterSpacing: -0.4,
    lineHeight: 37,
  },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
  },
});
