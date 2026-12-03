import { translate, type Locale } from '@djaveb/i18n';
import type { RefObject } from 'react';
import { isolateLtr } from '../api.ts';
import type {
  FeedbackBusinessAnswers,
  FeedbackBusinessType,
  FeedbackCallingProcess,
  FeedbackCallVolume,
} from '../types.ts';

type BusinessTypeLabelKey =
  | 'landingFeedbackBusinessTypeOnline'
  | 'landingFeedbackBusinessTypeRetail'
  | 'landingFeedbackBusinessTypeFood'
  | 'landingFeedbackBusinessTypeServices'
  | 'landingFeedbackBusinessTypeOther';

type VolumeLabelKey =
  | 'landingFeedbackVolume0To10'
  | 'landingFeedbackVolume11To50'
  | 'landingFeedbackVolume51To200'
  | 'landingFeedbackVolumeOver200';

type ProcessLabelKey =
  | 'landingFeedbackProcessManual'
  | 'landingFeedbackProcessMessages'
  | 'landingFeedbackProcessNone'
  | 'landingFeedbackProcessOther';

const businessTypeOptions: ReadonlyArray<{ value: FeedbackBusinessType; labelKey: BusinessTypeLabelKey }> = [
  { value: 'online-store', labelKey: 'landingFeedbackBusinessTypeOnline' },
  { value: 'local-shop', labelKey: 'landingFeedbackBusinessTypeRetail' },
  { value: 'restaurant-cafe', labelKey: 'landingFeedbackBusinessTypeFood' },
  { value: 'services', labelKey: 'landingFeedbackBusinessTypeServices' },
  { value: 'other', labelKey: 'landingFeedbackBusinessTypeOther' },
];

const volumeOptions: ReadonlyArray<{ value: FeedbackCallVolume; labelKey: VolumeLabelKey }> = [
  { value: 'volume-0-10', labelKey: 'landingFeedbackVolume0To10' },
  { value: 'volume-11-50', labelKey: 'landingFeedbackVolume11To50' },
  { value: 'volume-51-200', labelKey: 'landingFeedbackVolume51To200' },
  { value: 'volume-200-plus', labelKey: 'landingFeedbackVolumeOver200' },
];

const processOptions: ReadonlyArray<{ value: FeedbackCallingProcess; labelKey: ProcessLabelKey }> = [
  { value: 'manual-calls', labelKey: 'landingFeedbackProcessManual' },
  { value: 'customer-messages', labelKey: 'landingFeedbackProcessMessages' },
  { value: 'no-followup', labelKey: 'landingFeedbackProcessNone' },
  { value: 'other-process', labelKey: 'landingFeedbackProcessOther' },
];

export const FeedbackBusinessFields = ({
  locale,
  answers,
  showError,
  firstFieldRef,
  onAnswer,
}: {
  locale: Locale;
  answers: FeedbackBusinessAnswers;
  showError: boolean;
  firstFieldRef: RefObject<HTMLSelectElement | null>;
  onAnswer: (
    field: 'businessType' | 'dailyCallVolume' | 'currentProcess',
    value: FeedbackBusinessType | FeedbackCallVolume | FeedbackCallingProcess,
  ) => void;
}) => (
  <div className="mt-4 flex flex-col gap-3">
    <div>
      <label htmlFor="feedback-business-type" className="text-xs font-semibold text-emerald-950">
        {translate(locale, 'landingFeedbackBusinessTypeLabel')}
      </label>
      <select
        ref={firstFieldRef}
        id="feedback-business-type"
        value={answers.businessType ?? ''}
        onChange={(event) => {
          const value = event.target.value as FeedbackBusinessType;
          if (businessTypeOptions.some((option) => option.value === value)) onAnswer('businessType', value);
        }}
        aria-invalid={showError}
        data-testid="feedback-business-type"
        className="mt-1 w-full rounded-md border border-emerald-950/20 bg-white px-2 py-2 text-sm text-emerald-950"
      >
        <option value="">{translate(locale, 'landingFeedbackChooseOption')}</option>
        {businessTypeOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {translate(locale, option.labelKey)}
          </option>
        ))}
      </select>
    </div>
    {answers.businessType === null ? null : (
      <div>
        <label htmlFor="feedback-call-volume" className="text-xs font-semibold text-emerald-950">
          {translate(locale, 'landingFeedbackVolumeLabel')}
        </label>
        <select
          id="feedback-call-volume"
          value={answers.dailyCallVolume ?? ''}
          onChange={(event) => {
            const value = event.target.value as FeedbackCallVolume;
            if (volumeOptions.some((option) => option.value === value)) onAnswer('dailyCallVolume', value);
          }}
          aria-invalid={showError}
          data-testid="feedback-call-volume"
          className="mt-1 w-full rounded-md border border-emerald-950/20 bg-white px-2 py-2 text-sm text-emerald-950"
        >
          <option value="">{translate(locale, 'landingFeedbackChooseOption')}</option>
          {volumeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {isolateLtr(translate(locale, option.labelKey))}
            </option>
          ))}
        </select>
      </div>
    )}
    {answers.dailyCallVolume === null ? null : (
      <div>
        <label htmlFor="feedback-calling-process" className="text-xs font-semibold text-emerald-950">
          {translate(locale, 'landingFeedbackProcessLabel')}
        </label>
        <select
          id="feedback-calling-process"
          value={answers.currentProcess ?? ''}
          onChange={(event) => {
            const value = event.target.value as FeedbackCallingProcess;
            if (processOptions.some((option) => option.value === value)) onAnswer('currentProcess', value);
          }}
          aria-invalid={showError}
          data-testid="feedback-calling-process"
          className="mt-1 w-full rounded-md border border-emerald-950/20 bg-white px-2 py-2 text-sm text-emerald-950"
        >
          <option value="">{translate(locale, 'landingFeedbackChooseOption')}</option>
          {processOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {translate(locale, option.labelKey)}
            </option>
          ))}
        </select>
      </div>
    )}
    {showError ? (
      <p role="alert" className="text-xs font-medium text-red-700">
        {translate(locale, 'landingFeedbackBusinessRequired')}
      </p>
    ) : null}
  </div>
);
