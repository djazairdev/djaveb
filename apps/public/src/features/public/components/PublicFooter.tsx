import { translate, type Locale } from '@djaveb/i18n';
import { Link } from '@tanstack/react-router';

export const PublicFooter = ({ locale }: { locale: Locale }) => {
  return (
    <footer className="border-t border-emerald-950/10 bg-white/80">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-6 py-8 text-sm text-emerald-950/80 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl">{translate(locale, 'landingFooterNote')}</p>
        <nav aria-label={translate(locale, 'landingNavLabel')} className="flex items-center gap-6 font-medium">
          <Link to="/" className="hover:text-emerald-700">
            {translate(locale, 'landingNavHome')}
          </Link>
          <Link to="/about" className="hover:text-emerald-700">
            {translate(locale, 'landingNavAbout')}
          </Link>
        </nav>
      </div>
    </footer>
  );
};
