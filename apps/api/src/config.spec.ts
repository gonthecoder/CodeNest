import {
  googleAuthConfigured,
  smtpConfigured,
  validateEnvironment,
} from "./config";

const completeProductionEnvironment = () => ({
  NODE_ENV: "production",
  MONGODB_URI: "mongodb://database/codenest",
  WEB_ORIGIN: "https://codenest.example.test",
  JWT_ACCESS_SECRET: "a".repeat(32),
  EMAIL_VERIFICATION_SECRET: "b".repeat(32),
  SMTP_HOST: "smtp.resend.com",
  SMTP_PORT: "465",
  SMTP_USER: "resend",
  SMTP_PASS: "resend-api-key",
  SMTP_FROM: "CodeNest <no-reply@mail.example.test>",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  GOOGLE_CALLBACK_URL:
    "https://api.example.test/auth/google/callback",
});

describe("production environment validation", () => {
  it("rejects placeholder or short access secrets", () => {
    expect(() =>
      validateEnvironment({
        ...completeProductionEnvironment(),
        JWT_ACCESS_SECRET: "dev-access-secret",
      }),
    ).toThrow("Production configuration is invalid");
  });

  it("accepts a complete production core configuration", () => {
    const environment = completeProductionEnvironment();
    expect(validateEnvironment(environment)).toBe(environment);
  });

  it("rejects incomplete SMTP and Google integration groups", () => {
    const environment = completeProductionEnvironment();
    delete (environment as Partial<typeof environment>).SMTP_PASS;
    delete (environment as Partial<typeof environment>).GOOGLE_CALLBACK_URL;
    expect(() => validateEnvironment(environment)).toThrow(/SMTP_PASS/);
    expect(() => validateEnvironment(environment)).toThrow(
      /GOOGLE_CALLBACK_URL/,
    );
  });

  it("rejects shared verification secrets and non-HTTPS callback URLs", () => {
    const environment = {
      ...completeProductionEnvironment(),
      EMAIL_VERIFICATION_SECRET: "a".repeat(32),
      GOOGLE_CALLBACK_URL: "http://api.example.test/auth/google/callback",
    };
    expect(() => validateEnvironment(environment)).toThrow(/must differ/);
    expect(() => validateEnvironment(environment)).toThrow(/HTTPS/);
  });
});

describe("integration capability configuration", () => {
  it("requires every SMTP field", () => {
    const environment = completeProductionEnvironment();
    expect(smtpConfigured(environment)).toBe(true);
    expect(smtpConfigured({ ...environment, SMTP_FROM: "" })).toBe(false);
  });

  it("requires the Google callback URL as well as credentials", () => {
    const environment = completeProductionEnvironment();
    expect(googleAuthConfigured(environment)).toBe(true);
    expect(
      googleAuthConfigured({ ...environment, GOOGLE_CALLBACK_URL: "" }),
    ).toBe(false);
  });
});
