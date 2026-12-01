import { translate, type Locale } from '@djaveb/i18n';
import { CallMeForm } from './CallMeForm';
import { HeroPhone } from './HeroPhone';
import { PublicFooter } from './PublicFooter';

export const LandingPage = ({ locale }: { locale: Locale }) => {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--djaveb-paper)] text-emerald-950">
      <HeroPhone locale={locale}>
        <CallMeForm locale={locale} />
      </HeroPhone>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6">
        <section aria-labelledby="features-title" className="pt-4 pb-16">
          <h2 id="features-title" className="text-center text-2xl font-bold sm:text-3xl">
            {translate(locale, 'landingFeaturesTitle')}
          </h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            <article className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingFeatureVoiceTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingFeatureVoiceBody')}</p>
            </article>
            <article className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingFeatureDeviceTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingFeatureDeviceBody')}</p>
            </article>
            <article className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingFeatureReviewTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingFeatureReviewBody')}</p>
            </article>
          </div>
        </section>
        <section id="how-it-works" aria-labelledby="how-title" className="pb-20">
          <h2 id="how-title" className="text-center text-2xl font-bold sm:text-3xl">
            {translate(locale, 'landingHowTitle')}
          </h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            <li className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingStepOneTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingStepOneBody')}</p>
            </li>
            <li className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingStepTwoTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingStepTwoBody')}</p>
            </li>
            <li className="rounded-xl border border-emerald-950/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{translate(locale, 'landingStepThreeTitle')}</h3>
              <p className="mt-3 text-emerald-950/75">{translate(locale, 'landingStepThreeBody')}</p>
            </li>
          </ol>
        </section>
      </main>
      <PublicFooter locale={locale} />
    </div>
  );
};
