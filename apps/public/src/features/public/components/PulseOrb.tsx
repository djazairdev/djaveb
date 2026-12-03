// SPDX-License-Identifier: MIT
// Adapted from amunozdev/voiceorbs src/registry/orbe/pulse-orb/pulse-orb.tsx at
// 8b2799917734f52c9293a489e08982ca5b0187e9 (MIT).
// License and per-file provenance: licenses/third-party/voiceorbs-pulse-orb/NOTICE.md.
import type { CSSProperties } from 'react';
import styles from './PulseOrb.module.css';

export type PulseOrbState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'disabled';

const orbVars = (
  size: number | undefined,
  speed: number | undefined,
  colorFrom: string | undefined,
  colorTo: string | undefined,
): CSSProperties => {
  const vars: Record<string, string> = {};
  if (size !== undefined) vars['--orb-size'] = `${size}px`;
  if (speed !== undefined) vars['--orb-speed'] = `${speed}`;
  if (colorFrom !== undefined) vars['--orb-color-from'] = colorFrom;
  if (colorTo !== undefined) vars['--orb-color-to'] = colorTo;
  return vars as CSSProperties;
};

export const PulseOrb = ({
  state = 'idle',
  size = 160,
  speed = 1,
  colorFrom,
  colorTo,
  className,
}: {
  state?: PulseOrbState;
  size?: number;
  speed?: number;
  colorFrom?: string;
  colorTo?: string;
  className?: string;
}) => {
  const ringSets = [styles.ringSetIdle, styles.ringSetListen, styles.ringSetSpeak];

  return (
    <div
      aria-hidden="true"
      data-state={state}
      className={[styles.orb, className].filter(Boolean).join(' ')}
      style={orbVars(size, speed, colorFrom, colorTo)}
    >
      <span className={styles.glow} />
      {ringSets.map((set) => (
        <span key={set} className={`${styles.ringSet} ${set}`}>
          <span className={`${styles.ring} ${styles.ring1}`} />
          <span className={`${styles.ring} ${styles.ring2}`} />
          <span className={`${styles.ring} ${styles.ring3}`} />
        </span>
      ))}
      <span className={styles.arc}>
        <span className={styles.arcSpin}>
          <span className={styles.arcTurbo} />
        </span>
      </span>
      <span className={styles.coreShell}>
        <span className={styles.core} />
      </span>
    </div>
  );
};
