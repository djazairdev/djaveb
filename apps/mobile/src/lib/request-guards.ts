export type LatestRequestGuard = Readonly<{
  invalidate: () => void;
  run: <T>(operation: () => Promise<T>, onSuccess: (value: T) => void, onFailure: (error: unknown) => void) => Promise<boolean>;
}>;

export const createLatestRequestGuard = (): LatestRequestGuard => {
  let generation = 0;
  return {
    invalidate: () => {
      generation += 1;
    },
    run: async <T,>(operation: () => Promise<T>, onSuccess: (value: T) => void, onFailure: (error: unknown) => void) => {
      const requestGeneration = ++generation;
      let value: T;
      try {
        value = await operation();
      } catch (error) {
        const isLatest = requestGeneration === generation;
        if (isLatest) onFailure(error);
        return isLatest;
      }
      const isLatest = requestGeneration === generation;
      if (isLatest) onSuccess(value);
      return isLatest;
    },
  };
};

export const withDeadline = async <T,>(operation: Promise<T>, deadlineMs: number): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error('setup_check_timeout')), deadlineMs);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
};
