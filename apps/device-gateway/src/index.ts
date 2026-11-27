/** Stable package identity for future API composition; runtime semantics await D-19 and D-24. */
export const moduleId = 'device-gateway' as const;

export type ModuleId = typeof moduleId;
