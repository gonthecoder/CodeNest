const placeholderValues = new Set([
  'replace-with-a-long-random-secret',
  'replace-with-a-different-long-random-secret',
  'replace-with-a-third-long-random-secret',
  'dev-access-secret',
]);

const hasValues = (environment: Record<string, unknown>, keys: string[]) =>
  keys.every((key) => Boolean(String(environment[key] || '').trim()));

export const smtpConfigured = (
  environment: Record<string, unknown> = process.env,
) =>
  hasValues(environment, [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM',
  ]);

export const googleAuthConfigured = (
  environment: Record<string, unknown> = process.env,
) =>
  hasValues(environment, [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CALLBACK_URL',
  ]);

export function sepayCallbackOrigin() {
  try {
    const url = new URL(process.env.SEPAY_CALLBACK_ORIGIN ?? '');
    if (url.protocol === 'https:' && url.href === `${url.origin}/`)
      return url.origin;
  } catch {
    return undefined;
  }
}

export const sepayConfigured = () =>
  Boolean(
    process.env.SEPAY_MERCHANT_ID?.trim() &&
    process.env.SEPAY_SECRET_KEY?.trim().startsWith('spsk_test_') &&
    process.env.SEPAY_IPN_SECRET_KEY?.trim() &&
    process.env.SEPAY_IPN_SECRET_KEY.trim() !==
      process.env.SEPAY_SECRET_KEY.trim() &&
    sepayCallbackOrigin(),
  );

export function validateEnvironment(
  environment: Record<string, unknown>,
): Record<string, unknown> {
  if (environment.NODE_ENV !== 'production') return environment;

  const required = [
    'MONGODB_URI',
    'WEB_ORIGIN',
    'JWT_ACCESS_SECRET',
    'EMAIL_VERIFICATION_SECRET',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CALLBACK_URL',
  ];
  const missing = required.filter((key) => {
    const value = String(environment[key] || '');
    return !value || placeholderValues.has(value);
  });
  const accessSecret = String(environment.JWT_ACCESS_SECRET || '');
  const verificationSecret = String(
    environment.EMAIL_VERIFICATION_SECRET || '',
  );
  if (accessSecret && accessSecret.length < 32)
    missing.push('JWT_ACCESS_SECRET (minimum 32 characters)');
  if (verificationSecret && verificationSecret.length < 32)
    missing.push('EMAIL_VERIFICATION_SECRET (minimum 32 characters)');
  if (verificationSecret && verificationSecret === accessSecret)
    missing.push('EMAIL_VERIFICATION_SECRET (must differ from access secret)');

  for (const key of ['WEB_ORIGIN', 'GOOGLE_CALLBACK_URL']) {
    const value = String(environment[key] || '');
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') missing.push(`${key} (must use HTTPS)`);
      if (
        key === 'GOOGLE_CALLBACK_URL' &&
        url.pathname !== '/auth/google/callback'
      )
        missing.push(
          'GOOGLE_CALLBACK_URL (must end with /auth/google/callback)',
        );
    } catch {
      missing.push(`${key} (must be a valid URL)`);
    }
  }

  if (missing.length)
    throw new Error(
      `Production configuration is invalid: ${[...new Set(missing)].join(', ')}.`,
    );
  return environment;
}
