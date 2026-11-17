// MongoDB reports a unique-index violation as code 11000; `field` narrows it to one index.
export const isDuplicateKeyError = (error: unknown, field?: string) => {
  if (typeof error !== 'object' || error === null) return false;
  const { code, keyPattern } = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
  };
  return code === 11000 && (!field || keyPattern?.[field] === 1);
};
