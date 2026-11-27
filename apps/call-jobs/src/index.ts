/** Stable package identity for future API composition; job semantics await D-19 and D-24. */
export const moduleId = 'call-jobs' as const;

export type ModuleId = typeof moduleId;
