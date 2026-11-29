import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme, type TextInputInstance } from 'react-native';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';
import { getDirection, translate, type Locale, type MessageKey } from '@djaveb/i18n';
import type { WorkflowTemplateCatalogResponse } from '@djaveb/api-client';
import { DjavebBridge } from '../../../../modules/djaveb-bridge/index.ts';
import { canContinueToTemplateUnavailable } from '../../../lib/navigation-state.ts';

import { getOrderTemplateSampleDraft, validateOrderTemplateDraft, type TemplateFieldError, type TemplateInputDraft } from '../form';

type WorkflowTemplate = WorkflowTemplateCatalogResponse['templates'][number];

type TemplateInputScreenProps = Readonly<{
  locale: Locale;
  onBackToCatalog: () => void;
  onReviewAvailability: (isValidationSuccessful: boolean) => void;
  template: WorkflowTemplate;
}>;

const fieldLabels: Readonly<Record<string, MessageKey>> = {
  orderReference: 'workflowTemplates.order-confirmation.fields.orderReference',
  item: 'workflowTemplates.order-confirmation.fields.item',
  amount: 'workflowTemplates.order-confirmation.fields.amount',
  quantity: 'workflowTemplates.order-confirmation.fields.quantity',
  deliveryArea: 'workflowTemplates.order-confirmation.fields.deliveryArea',
};

const errorKeys: Readonly<Record<TemplateFieldError, MessageKey>> = {
  required: 's06RequiredField',
  invalid: 's06InvalidField',
  amount: 's06InvalidAmount',
  unsupported: 's06UnsupportedField',
};

export const TemplateInputScreen = ({ locale, onBackToCatalog, onReviewAvailability, template }: TemplateInputScreenProps) => {
  const direction = getDirection(locale);
  const isDark = useColorScheme() !== 'light';
  const colors = isDark ? darkColors : lightColors;
  const text = (key: MessageKey) => translate(locale, key);
  const sampleDraft = getOrderTemplateSampleDraft(template, locale);
  const [draft, setDraft] = useState<TemplateInputDraft>({});
  const [errors, setErrors] = useState<Readonly<Record<string, TemplateFieldError>>>({});
  const [statusMessage, setStatusMessage] = useState<MessageKey | undefined>();
  const [systemBottomInset, setSystemBottomInset] = useState<number | null>(null);
  const [systemInsetFailed, setSystemInsetFailed] = useState(false);
  const inputRefs = useRef<Record<string, TextInputInstance | null>>({});
  const fields = template.template.inputFields;
  const isRtl = direction === 'rtl';
  const readDirection = isRtl ? 'rtl' : 'ltr';

  useEffect(() => {
    let isCurrent = true;
    void DjavebBridge.getSystemBottomInsetDp().then(
      (inset) => {
        if (isCurrent && typeof inset === 'number' && Number.isFinite(inset) && inset >= 0) setSystemBottomInset(inset);
        else if (isCurrent) setSystemInsetFailed(true);
      },
      () => {
        if (isCurrent) setSystemInsetFailed(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  const fillSample = () => {
    if (!sampleDraft) {
      setStatusMessage('s06SampleUnavailable');
      return;
    }
    Keyboard.dismiss();
    setDraft(sampleDraft);
    setErrors({});
    setStatusMessage(undefined);
  };

  const validate = () => {
    const result = validateOrderTemplateDraft(template, draft, locale);
    setErrors(result.success ? {} : result.errors);
    setStatusMessage(result.success ? 's06ValidationPassed' : 's06ValidationRequired');
    if (!result.success) {
      const firstInvalidField = fields.find((field) => result.errors[field.id] !== undefined);
      if (firstInvalidField) inputRefs.current[firstInvalidField.id]?.focus();
      else Keyboard.dismiss();
      return;
    }
    Keyboard.dismiss();
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.canvas }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: systemInsetFailed ? 64 : 16 + (systemBottomInset ?? 0) }]} keyboardShouldPersistTaps="handled">
          <View style={[styles.topBar, isRtl ? styles.reverse : undefined]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('s06BackToCatalog')}
              onPress={onBackToCatalog}
              style={({ pressed }) => [styles.backButton, isRtl ? styles.reverse : undefined, pressed ? styles.pressed : undefined]}
            >
              <MaterialDesignIcons name={isRtl ? 'chevron-right' : 'chevron-left'} size={26} color={colors.text} />
              <Text style={[styles.backLabel, { color: colors.text, writingDirection: readDirection }]}>{text('s06BackToCatalog')}</Text>
            </Pressable>
            <Text style={[styles.brand, { color: colors.text }]}>{text('appName')}</Text>
          </View>

          <View style={[styles.heading, { alignItems: isRtl ? 'flex-end' : 'flex-start' }]}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06Title')}</Text>
            <Text style={[styles.subtitle, { color: colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06Subtitle')}</Text>
          </View>

          <View accessibilityRole="alert" style={[styles.notice, { backgroundColor: colors.notice, borderColor: colors.border }]}>
            <MaterialDesignIcons name="alert-outline" size={22} color={colors.warning} />
            <Text style={[styles.noticeText, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06FictionalWarning')}</Text>
          </View>

          <View style={[styles.callNotice, isRtl ? styles.reverse : undefined, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <MaterialDesignIcons name="phone-cancel-outline" size={20} color={colors.secondary} />
            <Text style={[styles.callNoticeText, { color: colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06CallUnavailable')}</Text>
          </View>
          {systemInsetFailed ? <Text accessibilityRole="alert" style={[styles.fieldError, { color: colors.error, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06InsetsUnavailable')}</Text> : null}

          {sampleDraft ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('s06SampleFill')}
              onPress={fillSample}
              style={({ pressed }) => [styles.sampleButton, isRtl ? styles.reverse : undefined, { borderColor: colors.border }, pressed ? styles.pressed : undefined]}
            >
              <MaterialDesignIcons name="auto-fix" size={20} color={colors.highlight} />
              <Text style={[styles.sampleButtonText, { color: colors.highlight, writingDirection: readDirection }]}>{text('s06SampleFill')}</Text>
            </Pressable>
          ) : (
            <Text accessibilityRole="alert" style={[styles.fieldError, { color: colors.error, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text('s06SampleUnavailable')}</Text>
          )}

          <View style={styles.fields}>
            {fields.map((field, index) => {
              const labelKey = fieldLabels[field.id];
              const error = errors[field.id];
              const isAmount = field.id === 'amount';
              const isQuantity = field.id === 'quantity';
              return (
                <View key={field.id} style={styles.field}>
                  <Text nativeID={`${field.id}-label`} style={[styles.label, { color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>
                    {labelKey ? text(labelKey) : text('s06UnsupportedField')}{field.required ? ' *' : ''}
                  </Text>
                  <TextInput
                    ref={(input) => { inputRefs.current[field.id] = input; }}
                    accessibilityLabel={labelKey ? text(labelKey) : text('s06UnsupportedField')}
                    accessibilityHint={error ? text(errorKeys[error]) : undefined}
                    accessibilityLabelledBy={`${field.id}-label`}
                    accessibilityLiveRegion={error ? 'polite' : 'none'}
                    autoCapitalize={isAmount || isQuantity ? 'none' : 'sentences'}
                    autoCorrect={!isAmount && !isQuantity}
                    keyboardType={isAmount || isQuantity ? 'decimal-pad' : 'default'}
                    onChangeText={(value) => {
                      setDraft((current) => ({ ...current, [field.id]: value }));
                      setErrors((current) => {
                        if (!current[field.id]) return current;
                        const next = { ...current };
                        delete next[field.id];
                        return next;
                      });
                      setStatusMessage(undefined);
                    }}
                    onSubmitEditing={() => {
                      const nextField = fields[index + 1];
                      if (nextField) inputRefs.current[nextField.id]?.focus();
                      else Keyboard.dismiss();
                    }}
                    placeholder={labelKey ? text(labelKey) : undefined}
                    placeholderTextColor={colors.placeholder}
                    returnKeyType={index < fields.length - 1 ? 'next' : 'done'}
                    selectTextOnFocus={false}
                    style={[styles.input, { backgroundColor: colors.input, borderColor: error ? colors.error : colors.border, color: colors.text, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}
                    value={draft[field.id] ?? ''}
                  />
                  {error ? <Text accessibilityRole="alert" style={[styles.fieldError, { color: colors.error, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text(errorKeys[error])}</Text> : null}
                </View>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={text('s06CheckDetails')}
            onPress={validate}
            style={({ pressed }) => [styles.submitButton, { backgroundColor: colors.highlight }, pressed ? styles.pressed : undefined]}
          >
            <Text style={[styles.submitText, { color: isDark ? '#1F1A2A' : '#FFFFFF' }]}>{text('s06CheckDetails')}</Text>
          </Pressable>
          {statusMessage ? <Text accessibilityLiveRegion="polite" style={[styles.statusText, { color: statusMessage === 's06ValidationPassed' ? colors.success : colors.secondary, textAlign: isRtl ? 'right' : 'left', writingDirection: readDirection }]}>{text(statusMessage)}</Text> : null}
          {canContinueToTemplateUnavailable(statusMessage === 's06ValidationPassed', template.availability) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onReviewAvailability(statusMessage === 's06ValidationPassed')}
              style={({ pressed }) => [styles.availabilityButton, { backgroundColor: colors.surface, borderColor: colors.border }, pressed ? styles.pressed : undefined]}
            >
              <Text style={[styles.availabilityButtonText, { color: colors.highlight, writingDirection: readDirection }]}>{text('s07ViewAvailability')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const darkColors = {
  border: 'rgba(255,255,255,0.10)',
  canvas: '#0B0D10',
  error: '#FDA4AF',
  highlight: '#C4B5FD',
  input: 'rgba(255,255,255,0.045)',
  notice: 'rgba(245,158,11,0.10)',
  placeholder: '#8A8495',
  secondary: '#B9B5C4',
  success: '#86EFAC',
  surface: 'rgba(255,255,255,0.06)',
  text: '#F5F3FA',
  warning: '#FBBF24',
};

const lightColors = {
  border: 'rgba(31,26,42,0.12)',
  canvas: '#F6F4FA',
  error: '#BE123C',
  highlight: '#6D28D9',
  input: 'rgba(255,255,255,0.88)',
  notice: '#FFF7ED',
  placeholder: '#756F82',
  secondary: '#595466',
  success: '#15803D',
  surface: 'rgba(255,255,255,0.88)',
  text: '#1F1A2A',
  warning: '#B45309',
};

const styles = StyleSheet.create({
  availabilityButton: { alignItems: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center', minHeight: 52, paddingHorizontal: 16 },
  availabilityButtonText: { fontSize: 16, fontWeight: '700', textAlign: 'center', writingDirection: 'auto' },
  backButton: { alignItems: 'center', flexDirection: 'row', gap: 2, minHeight: 48, minWidth: 48, paddingHorizontal: 4 },
  backLabel: { fontSize: 14, fontWeight: '600', writingDirection: 'auto' },
  brand: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  callNotice: { alignItems: 'center', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  callNoticeText: { flex: 1, fontSize: 13, lineHeight: 19, writingDirection: 'auto' },
  content: { gap: 16, paddingHorizontal: 20, paddingTop: 12 },
  field: { gap: 7 },
  fieldError: { fontSize: 13, lineHeight: 18, writingDirection: 'auto' },
  fields: { gap: 16 },
  flex: { flex: 1 },
  heading: { gap: 6 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, fontSize: 16, minHeight: 52, paddingHorizontal: 14, paddingVertical: 12, writingDirection: 'auto' },
  label: { fontSize: 14, fontWeight: '700', writingDirection: 'auto' },
  notice: { alignItems: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10, padding: 14 },
  noticeText: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 21, writingDirection: 'auto' },
  pressed: { opacity: 0.72 },
  reverse: { flexDirection: 'row-reverse' },
  safeArea: { flex: 1 },
  sampleButton: { alignItems: 'center', alignSelf: 'flex-start', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 8, minHeight: 48, paddingHorizontal: 14 },
  sampleButtonText: { fontSize: 14, fontWeight: '700', writingDirection: 'auto' },
  statusText: { fontSize: 14, fontWeight: '600', lineHeight: 20, writingDirection: 'auto' },
  submitButton: { alignItems: 'center', borderRadius: 16, justifyContent: 'center', minHeight: 52, paddingHorizontal: 18 },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  subtitle: { fontSize: 15, lineHeight: 21, writingDirection: 'auto' },
  title: { fontSize: 26, fontWeight: '800', lineHeight: 32, writingDirection: 'auto' },
  topBar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 48 },
});
