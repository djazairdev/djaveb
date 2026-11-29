export type WorkflowValidationLimits = {
  maxNodes: number;
  maxEdges: number;
  maxAiCalls: number;
  maxCalls: number;
  maxCallDurationSeconds: number;
  maxRunLifetimeSeconds: number;
};

const validationLimitKeys: readonly (keyof WorkflowValidationLimits)[] = [
  'maxNodes', 'maxEdges', 'maxAiCalls', 'maxCalls', 'maxCallDurationSeconds', 'maxRunLifetimeSeconds',
];

export const validWorkflowValidationLimits = (value: unknown): value is WorkflowValidationLimits => {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== validationLimitKeys.length || validationLimitKeys.some((key) => !Object.hasOwn(value, key))) return false;
    return validationLimitKeys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && 'value' in descriptor
        && Number.isSafeInteger(descriptor.value) && descriptor.value > 0;
    });
  } catch {
    return false;
  }
};
