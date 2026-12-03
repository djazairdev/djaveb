import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getDirection, localeCatalog, resolveLocale, translate } from '@djaveb/i18n';

const landingKeys = [
  'landingNavHome',
  'landingNavAbout',
  'landingHeroEyebrow',
  'landingHeroTitle',
  'landingHeroSubtitle',
  'landingHeroPrimaryCta',
  'landingHeroSecondaryCta',
  'landingFeaturesTitle',
  'landingFeatureVoiceTitle',
  'landingFeatureVoiceBody',
  'landingFeatureDeviceTitle',
  'landingFeatureDeviceBody',
  'landingFeatureReviewTitle',
  'landingFeatureReviewBody',
  'landingHowTitle',
  'landingStepOneTitle',
  'landingStepOneBody',
  'landingStepTwoTitle',
  'landingStepTwoBody',
  'landingStepThreeTitle',
  'landingStepThreeBody',
  'landingAboutTitle',
  'landingAboutBodyOne',
  'landingAboutBodyTwo',
  'landingFooterNote',
  'landingDemoCallTitle',
  'landingDemoCallSubtitle',
  'landingDemoCallTypeLabel',
  'landingDemoCallTypeOrderConfirmation',
  'landingDemoCallLanguageLabel',
  'landingDemoCallLanguageDarija',
  'landingDemoCallLanguageArabic',
  'landingDemoCallLanguageFrench',
  'landingDemoCallPhoneLabel',
  'landingDemoCallPhonePlaceholder',
  'landingDemoCallPhoneHint',
  'landingDemoCallPhoneError',
  'landingDemoCallConsentLabel',
  'landingDemoCallConsentError',
  'landingDemoCallSubmit',
  'landingDemoCallNote',
  'landingDemoCallUnavailableTitle',
  'landingDemoCallUnavailableBody',
  'landingDemoCallUnavailableNotice',
  'landingVerifyDialogTitle',
  'landingVerifyClose',
  'landingVerifyStepConfirm',
  'landingVerifyStepCode',
  'landingVerifyStepCall',
  'landingVerifyStepFeedback',
  'landingVerifyProgressLabel',
  'landingVerifyStepCurrent',
  'landingVerifyStepUpcoming',
  'landingVerifyConfirmTitle',
  'landingVerifyConfirmIntro',
  'landingVerifyTemplateLabel',
  'landingVerifyLanguageLabel',
  'landingVerifyNumberLabel',
  'landingVerifyNormalizedTo',
  'landingVerifyConsentLabel',
  'landingVerifyCarrierCharges',
  'landingVerifySendCode',
  'landingVerifyCancel',
  'landingVerifyServiceUnavailableTitle',
  'landingVerifyServiceUnavailableBody',
  'landingVerifySecurityTitle',
  'landingVerifySecurityLoading',
  'landingVerifySecurityReady',
  'landingVerifySecurityError',
  'landingVerifySecurityExpired',
  'landingVerifySecurityRetry',
  'landingVerifySecurityUnavailable',
  'landingVerifySecurityVerified',
  'landingVerifyCodeTitle',
  'landingVerifyCodeIntro',
  'landingVerifyCodeLabel',
  'landingVerifyCodeInvalid',
  'landingVerifyAttemptsRemaining',
  'landingVerifyDeliveryPending',
  'landingVerifyDeliverySent',
  'landingVerifyDeliveryFailed',
  'landingVerifyDeliveryAmbiguous',
  'landingVerifyCodeExpired',
  'landingVerifyCodeExhausted',
  'landingVerifyResendCode',
  'landingVerifyResendCountdown',
  'landingVerifyVerifyCode',
  'landingVerifyChangeNumber',
  'landingVerifySessionExpired',
  'landingVerifyHandoffVerified',
  'landingVerifyCallQueued',
  'landingVerifyCallUnavailableTitle',
  'landingVerifyReasonCallDispatchDisabled',
  'landingVerifyReasonGatewayUnavailable',
  'landingVerifyReasonSpendLimitReached',
  'landingVerifyReasonCallQuotaExhausted',
  'landingVerifyReasonCallPolicyDenied',
  'landingVerifyCallLiveTitle',
  'landingVerifyCallStateQueued',
  'landingVerifyCallStateDialing',
  'landingVerifyCallStateRinging',
  'landingVerifyCallStateConnected',
  'landingVerifyCallStateCompleted',
  'landingVerifyCallStateFailed',
  'landingVerifyCallElapsed',
  'landingVerifyCallFinalDuration',
  'landingVerifyCallCancel',
  'landingVerifyCallCancelPending',
  'landingVerifyCallLoading',
  'landingVerifyCallStale',
  'landingVerifyCallStatusUnavailableTitle',
  'landingVerifyCallStatusUnavailableBody',
  'landingVerifyCallFailedRecovery',
  'landingFeedbackTitle',
  'landingFeedbackIntro',
  'landingFeedbackOverall',
  'landingFeedbackDarija',
  'landingFeedbackVoice',
  'landingFeedbackSpeed',
  'landingFeedbackRatingValue',
  'landingFeedbackVisitorQuestion',
  'landingFeedbackVisitorBusiness',
  'landingFeedbackVisitorTesting',
  'landingFeedbackBusinessTypeLabel',
  'landingFeedbackBusinessTypeOnline',
  'landingFeedbackBusinessTypeRetail',
  'landingFeedbackBusinessTypeFood',
  'landingFeedbackBusinessTypeServices',
  'landingFeedbackBusinessTypeOther',
  'landingFeedbackVolumeLabel',
  'landingFeedbackVolume0To10',
  'landingFeedbackVolume11To50',
  'landingFeedbackVolume51To200',
  'landingFeedbackVolumeOver200',
  'landingFeedbackProcessLabel',
  'landingFeedbackProcessManual',
  'landingFeedbackProcessMessages',
  'landingFeedbackProcessNone',
  'landingFeedbackProcessOther',
  'landingFeedbackChooseOption',
  'landingFeedbackSubmit',
  'landingFeedbackSkip',
  'landingFeedbackDone',
  'landingFeedbackVisitorRequired',
  'landingFeedbackBusinessRequired',
  'landingFeedbackUnavailableTitle',
  'landingFeedbackUnavailableBody',
  'landingFeedbackSavedTitle',
  'landingFeedbackSavedBody',
  'landingFeedbackFailedTitle',
  'landingFeedbackFailedBody',
  'landingFeedbackNotCompletedTitle',
  'landingFeedbackNotCompletedBody',
  'landingFeedbackPilotTitle',
  'landingFeedbackPilotBody',
];

test('landing catalog exposes the same keys in Arabic, French, and English', () => {
  assert.ok(landingKeys.length >= 20);
  for (const locale of ['ar', 'fr', 'en']) {
    for (const key of landingKeys) {
      assert.equal(typeof localeCatalog[locale][key], 'string');
      assert.ok(localeCatalog[locale][key].length > 0);
    }
  }
});

test('landing keys resolve through translate in every locale with Arabic fallback copy distinct from keys', () => {
  for (const locale of ['ar', 'fr', 'en']) {
    for (const key of landingKeys) {
      const value = translate(locale, key);
      assert.equal(value, localeCatalog[locale][key]);
      assert.notEqual(value, key);
    }
  }
  assert.match(translate('en', 'landingHeroTitle'), /cash-on-delivery/i);
  assert.match(translate('fr', 'landingHeroTitle'), /paiement à la livraison/i);
  assert.match(translate('ar', 'landingHeroTitle'), /الدفع عند الاستلام/);
  assert.equal(translate('en', 'landingDemoCallTitle'), 'Try a real call now');
  assert.equal(translate('ar', 'landingDemoCallTitle'), 'جرّب الآن مكالمة حقيقية');
  assert.equal(translate('en', 'landingDemoCallSubmit'), 'Call me for free');
  assert.equal(translate('en', 'landingDemoCallNote'), 'No registration or app download.');
});

test('public locale contract defaults to Arabic and drives direction', () => {
  assert.equal(resolveLocale(undefined, undefined), 'ar');
  assert.equal(resolveLocale(null, 'ar'), 'ar');
  assert.equal(resolveLocale('fr-CA', 'ar'), 'fr');
  assert.equal(resolveLocale('en-US', 'ar'), 'en');
  assert.equal(resolveLocale('unknown', 'DZ'), 'ar');
  assert.equal(getDirection('ar'), 'rtl');
  assert.equal(getDirection('fr'), 'ltr');
  assert.equal(getDirection('en'), 'ltr');
  assert.equal(translate(resolveLocale(undefined, undefined), 'appName'), 'Djaveb');
});
