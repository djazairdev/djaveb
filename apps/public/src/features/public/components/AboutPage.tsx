import { translate, type Locale } from '@djaveb/i18n';
import { PublicFooter } from './PublicFooter';

export const AboutPage = ({ locale }: { locale: Locale }) => {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--djaveb-paper)] text-emerald-950">
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="text-3xl font-bold sm:text-4xl">{translate(locale, 'landingAboutTitle')}</h1>
        <p className="mt-6 text-lg text-emerald-950/80">{translate(locale, 'landingAboutBodyOne')}</p>
        <p className="mt-4 text-lg text-emerald-950/80">{translate(locale, 'landingAboutBodyTwo')}</p>
      </main>
      <PublicFooter locale={locale} />
    </div>
  );
};
