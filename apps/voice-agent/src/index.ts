/** Stable package identity for future API composition; runtime selection waits for G2. */
export const moduleId = 'voice-agent' as const;

export type ModuleId = typeof moduleId;
