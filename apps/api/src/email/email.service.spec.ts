import nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

const smtpEnvironment = {
  SMTP_HOST: 'smtp.resend.com',
  SMTP_PORT: '465',
  SMTP_USER: 'resend',
  SMTP_PASS: 're_test_key',
  SMTP_FROM: 'CodeNest <no-reply@mail.example.test>',
};

describe('EmailService', () => {
  const originalEnvironment = process.env;

  beforeEach(() => {
    process.env = { ...originalEnvironment, ...smtpEnvironment };
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env = originalEnvironment;
  });

  it('creates one secure Resend transport and sends text and HTML', async () => {
    const sendMail = jest.fn().mockResolvedValue({ messageId: 'email-1' });
    jest
      .mocked(nodemailer.createTransport)
      .mockReturnValue({ sendMail } as never);
    const service = new EmailService();

    await expect(
      service.sendVerification({
        userId: 'user-1',
        email: 'student@example.test',
        verificationUrl: 'https://web.example.test/verify-email?token=signed',
      }),
    ).resolves.toEqual({ status: 'sent' });

    expect(nodemailer.createTransport).toHaveBeenCalledTimes(1);
    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.resend.com',
        port: 465,
        secure: true,
        auth: { user: 'resend', pass: 're_test_key' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: smtpEnvironment.SMTP_FROM,
        text: expect.stringContaining('expires in 24 hours'),
        html: expect.stringContaining('Verify email'),
      }),
    );
  });

  it('returns a safe failed state when Resend rejects delivery', async () => {
    const sendMail = jest.fn().mockRejectedValue(new Error('SMTP rejected'));
    jest
      .mocked(nodemailer.createTransport)
      .mockReturnValue({ sendMail } as never);
    const service = new EmailService();

    await expect(
      service.sendVerification({
        userId: 'user-1',
        email: 'student@example.test',
        verificationUrl: 'https://web.example.test/verify-email?token=signed',
      }),
    ).resolves.toEqual({ status: 'failed' });
  });

  it('sends a one-hour password reset link in text and HTML', async () => {
    const sendMail = jest.fn().mockResolvedValue({ messageId: 'email-2' });
    jest
      .mocked(nodemailer.createTransport)
      .mockReturnValue({ sendMail } as never);
    const service = new EmailService();

    await expect(
      service.sendPasswordReset({
        userId: 'user-1',
        email: 'student@example.test',
        resetUrl:
          'https://web.example.test/reset-password?token=signed-reset-token',
      }),
    ).resolves.toEqual({ status: 'sent' });

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Reset your CodeNest password',
        text: expect.stringContaining('expires in 1 hour'),
        html: expect.stringContaining('Set new password'),
      }),
    );
  });

  it('does not create a transport for an incomplete SMTP group', async () => {
    process.env = { ...originalEnvironment };
    const service = new EmailService();

    await expect(
      service.sendVerification({
        userId: 'user-1',
        email: 'student@example.test',
        verificationUrl: 'http://localhost:5173/verify-email?token=signed',
      }),
    ).resolves.toEqual({ status: 'not_configured' });
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
  });
});
