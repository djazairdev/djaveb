import { translate, type Locale } from '@djaveb/i18n';
import { FEEDBACK_RATING_VALUES } from '../feedback.ts';
import type { FeedbackRating, FeedbackRatingKey } from '../types.ts';

type RatingLabelKey =
  | 'landingFeedbackOverall'
  | 'landingFeedbackDarija'
  | 'landingFeedbackVoice'
  | 'landingFeedbackSpeed';

const ratingLabels: Record<FeedbackRatingKey, RatingLabelKey> = {
  overall: 'landingFeedbackOverall',
  darija: 'landingFeedbackDarija',
  voice: 'landingFeedbackVoice',
  speed: 'landingFeedbackSpeed',
};

export const FeedbackRatingField = ({
  locale,
  ratingKey,
  value,
  onSelect,
}: {
  locale: Locale;
  ratingKey: FeedbackRatingKey;
  value: FeedbackRating | null;
  onSelect: (ratingKey: FeedbackRatingKey, rating: FeedbackRating) => void;
}) => (
  <fieldset className="mt-3 rounded-md border border-emerald-950/10 bg-emerald-950/[0.03] px-3 py-2">
    <legend className="px-1 text-xs font-semibold text-emerald-950">
      {translate(locale, ratingLabels[ratingKey])}
    </legend>
    <div className="flex items-center justify-between gap-1" dir="ltr">
      {FEEDBACK_RATING_VALUES.map((option) => {
        const checked = value === option;
        return (
          <label
            key={option}
            className={checked
              ? 'flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-emerald-800 text-sm font-bold text-white'
              : 'flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-emerald-950/20 bg-white text-sm font-semibold text-emerald-950 hover:bg-emerald-950/5'}
          >
            <input
              type="radio"
              name={`feedback-rating-${ratingKey}`}
              value={option}
              checked={checked}
              onChange={() => {
                onSelect(ratingKey, option);
              }}
              aria-label={translate(locale, 'landingFeedbackRatingValue', { value: String(option) })}
              data-testid={`feedback-rating-${ratingKey}-${option}`}
              className="sr-only"
            />
            <span aria-hidden="true">{option}</span>
          </label>
        );
      })}
    </div>
  </fieldset>
);
