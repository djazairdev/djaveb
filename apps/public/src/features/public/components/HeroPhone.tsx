import { translate, type Locale } from '@djaveb/i18n';
import { Link } from '@tanstack/react-router';
import { type ReactNode } from 'react';
import bgImage from '../../../assets/bg-image.png';



export const HeroPhone = ({ locale, children }: { locale: Locale; children: ReactNode }) => {
  return (
    <section className="relative w-full overflow-x-clip">
      <div className="mx-auto w-full max-w-6xl px-6 pt-10 pb-8 text-center lg:absolute lg:left-[52%] lg:right-[3%] lg:top-1/2 lg:z-20 lg:mx-0 lg:w-auto lg:max-w-none lg:-translate-y-1/2 lg:p-0 lg:text-start">
        <p className="text-xs font-semibold tracking-widest text-emerald-700 uppercase lg:text-cyan-300">
          {translate(locale, 'landingHeroEyebrow')}
        </p>
        <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-bold text-balance text-emerald-950 sm:text-5xl lg:mx-0 lg:text-white">
          {translate(locale, 'landingHeroTitle')}
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-emerald-950/75 lg:mx-0 lg:text-white/85">
          {translate(locale, 'landingHeroSubtitle')}
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-4 lg:justify-start">
          <a
            href="#how-it-works"
            className="rounded-md bg-emerald-800 px-6 py-3 font-semibold text-white hover:bg-emerald-700 lg:bg-blue-600 lg:hover:bg-blue-500"
          >
            {translate(locale, 'landingHeroPrimaryCta')}
          </a>
          <Link
            to="/about"
            className="rounded-md border border-emerald-800 px-6 py-3 font-semibold text-emerald-900 hover:bg-emerald-50 lg:border-white/40 lg:text-white lg:hover:bg-white/10"
          >
            {translate(locale, 'landingHeroSecondaryCta')}
          </Link>
        </div>
      </div>
      <div className="relative aspect-[1672/941] w-full overflow-hidden bg-[var(--djaveb-phone-panel)]">
        <img
          src={bgImage}
          alt=""
          width={1672}
          height={941}
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover"
        />
      </div>
      <div
        className="relative z-10 mx-auto mt-6 w-[calc(100%-2rem)] max-w-md rounded-[18px] bg-[var(--djaveb-phone-panel)] px-4 pt-6 pb-10 [transform-origin:0_0] sm:px-6 lg:absolute lg:left-[32.30%] lg:top-[17.53%] lg:mt-0 lg:h-[64.29%] lg:w-[16.63%] lg:max-w-none lg:rounded-none lg:bg-transparent lg:p-0 lg:supports-[zoom:2]:h-[128.58%] lg:supports-[zoom:2]:w-[33.26%] lg:supports-[zoom:2]:[transform:scale(0.5)]"
      >
        {children}
      </div>
    </section>
  );
};
