# Voice Orbs Pulse Orb

- Upstream: [amunozdev/voiceorbs](https://github.com/amunozdev/voiceorbs)
- Pinned revision: `8b2799917734f52c9293a489e08982ca5b0187e9` (upstream `HEAD` resolved on 2026-12-03).
- Vendored files: `src/registry/orbe/pulse-orb/pulse-orb.tsx` and `src/registry/orbe/pulse-orb/pulse-orb.module.css`, plus the `OrbState` type and `orbVars` helper excerpted from `src/registry/lib/orb-state.ts`.
- Local copies: `apps/public/src/features/public/components/PulseOrb.tsx` and `apps/public/src/features/public/components/PulseOrb.module.css`.
- License: MIT, Copyright (c) 2026 Alexis Munoz; see [LICENSE-MIT.txt](LICENSE-MIT.txt). The license text was verified against the upstream `LICENSE` file at the pinned revision.
- Adaptations: removed the animation-frame level loop (`useOrbLevel`), the `levelRef` prop, audio inputs, microphone access, `role="img"` labelling, and ref forwarding. The orb is decorative and hidden from assistive technology (`aria-hidden`); motion is purely CSS-driven and the upstream reduced-motion rules are retained. Call-state mapping lives in the landing app, not in the vendored files.
- No runtime package was added; no upstream code is fetched at build or run time.
