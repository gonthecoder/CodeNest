const baseUrl = process.env.STAGING_API_URL;
if (!baseUrl)
  throw new Error('Set STAGING_API_URL before running the smoke check.');

for (const path of ['/health', '/ready']) {
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`);
  const body = await response.text();
  if (!response.ok)
    throw new Error(`${path} failed (${response.status}): ${body}`);
  console.log(`${path}: ${body}`);
}

const capabilitiesResponse = await fetch(
  `${baseUrl.replace(/\/$/, '')}/auth/capabilities`,
);
if (!capabilitiesResponse.ok)
  throw new Error(
    `/auth/capabilities failed (${capabilitiesResponse.status}).`,
  );
const capabilities = await capabilitiesResponse.json();
if (!capabilities.smtp || !capabilities.google)
  throw new Error(
    'Resend SMTP and Google OAuth must both be configured on staging.',
  );
console.log('/auth/capabilities: SMTP and Google are configured');

const googleStart = await fetch(
  `${baseUrl.replace(/\/$/, '')}/auth/google?requestedRole=student`,
  { redirect: 'manual' },
);
const googleLocation = googleStart.headers.get('location');
if (
  googleStart.status !== 302 ||
  !googleLocation?.startsWith('https://accounts.google.com/')
)
  throw new Error(
    'Google OAuth did not return the expected provider redirect.',
  );
console.log('/auth/google: provider redirect prepared');
