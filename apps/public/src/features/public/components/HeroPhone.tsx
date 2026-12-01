import { translate, type Locale } from '@djaveb/i18n';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import bgImage from '../../../assets/bg-image.png';

type PhonePoint = { x: number; y: number };

const phoneScreenQuad: ReadonlyArray<PhonePoint> = [
  { x: 0.323, y: 0.1785 },
  { x: 0.4964, y: 0.1615 },
  { x: 0.4988, y: 0.8225 },
  { x: 0.3254, y: 0.8342 },
];

const solveLinearSystem = (matrix: Array<Array<number>>, vector: Array<number>): Array<number> => {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index] ?? 0]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(rows[row]?.[column] ?? 0) > Math.abs(rows[pivot]?.[column] ?? 0)) pivot = row;
    }
    const pivotRow = rows[pivot];
    if (pivotRow === undefined) continue;
    rows[pivot] = rows[column] ?? pivotRow;
    rows[column] = pivotRow;
    const divisor = rows[column]?.[column] ?? 1;
    for (let cell = column; cell <= size; cell += 1) {
      const current = rows[column];
      if (current !== undefined) current[cell] = (current[cell] ?? 0) / divisor;
    }
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = rows[row]?.[column] ?? 0;
      if (factor === 0) continue;
      for (let cell = column; cell <= size; cell += 1) {
        const current = rows[row];
        if (current !== undefined) current[cell] = (current[cell] ?? 0) - factor * (rows[column]?.[cell] ?? 0);
      }
    }
  }
  return rows.map((row) => row[size] ?? 0);
};

const computePerspectiveMatrix3d = (width: number, height: number, destination: ReadonlyArray<PhonePoint>): string => {
  const source: ReadonlyArray<PhonePoint> = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const matrix: Array<Array<number>> = [];
  const vector: Array<number> = [];
  for (let index = 0; index < 4; index += 1) {
    const point = source[index] ?? { x: 0, y: 0 };
    const target = destination[index] ?? { x: 0, y: 0 };
    matrix.push([point.x, point.y, 1, 0, 0, 0, -target.x * point.x, -target.x * point.y]);
    vector.push(target.x);
    matrix.push([0, 0, 0, point.x, point.y, 1, -target.y * point.x, -target.y * point.y]);
    vector.push(target.y);
  }
  const [a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0] = solveLinearSystem(matrix, vector);
  const values = [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${values.map((value) => Number(value.toFixed(8))).join(', ')})`;
};

export const HeroPhone = ({ locale, children }: { locale: Locale; children: ReactNode }) => {
  const sectionRef = useRef<HTMLElement>(null);
  const formWrapRef = useRef<HTMLDivElement>(null);
  const [perspectiveTransform, setPerspectiveTransform] = useState<string | undefined>(undefined);

  useEffect(() => {
    const section = sectionRef.current;
    const formWrap = formWrapRef.current;
    if (section === null || formWrap === null) return;
    const updatePerspective = () => {
      if (!window.matchMedia('(min-width: 1024px)').matches) {
        setPerspectiveTransform(undefined);
        return;
      }
      const stageWidth = section.clientWidth;
      const stageHeight = section.clientHeight;
      const width = formWrap.offsetWidth;
      const height = formWrap.offsetHeight;
      if (stageWidth === 0 || stageHeight === 0 || width === 0 || height === 0) return;
      const originX = formWrap.offsetLeft;
      const originY = formWrap.offsetTop;
      const destination = phoneScreenQuad.map((point) => ({
        x: point.x * stageWidth - originX,
        y: point.y * stageHeight - originY,
      }));
      setPerspectiveTransform(computePerspectiveMatrix3d(width, height, destination));
    };
    updatePerspective();
    const observer = new ResizeObserver(updatePerspective);
    observer.observe(section);
    window.addEventListener('resize', updatePerspective);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePerspective);
    };
  }, []);

  return (
    <section ref={sectionRef} className="relative w-full overflow-x-clip">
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
        ref={formWrapRef}
        style={perspectiveTransform === undefined ? undefined : { transform: perspectiveTransform }}
        className="relative z-10 mx-auto mt-6 w-[calc(100%-2rem)] max-w-md rounded-[18px] bg-[var(--djaveb-phone-panel)] px-4 pt-6 pb-10 [transform-origin:0_0] sm:px-6 lg:absolute lg:left-[32.30%] lg:top-[17.53%] lg:mt-0 lg:h-[64.29%] lg:w-[16.63%] lg:max-w-none lg:rounded-none lg:bg-transparent lg:p-0 lg:supports-[zoom:2]:h-[128.58%] lg:supports-[zoom:2]:w-[33.26%] lg:supports-[zoom:2]:[transform:scale(0.5)]"
      >
        {children}
      </div>
    </section>
  );
};
