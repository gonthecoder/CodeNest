import { Injectable, Logger } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { smtpConfigured } from "../config";

export type EmailDelivery = {
  status: "sent" | "failed" | "not_configured";
};

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporter?: Transporter;

  constructor() {
    if (!this.configured) return;
    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  get configured() {
    return smtpConfigured();
  }

  async sendVerification(input: {
    userId: string;
    email: string;
    verificationUrl: string;
  }): Promise<EmailDelivery> {
    if (!this.transporter)
      return { status: "not_configured" };

    try {
      const result = await this.transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: input.email,
        subject: "Verify your CodeNest email",
        text: [
          "Welcome to CodeNest.",
          "",
          "Verify your email using this link:",
          input.verificationUrl,
          "",
          "This link expires in 24 hours. If you did not create this account, you can ignore this email.",
        ].join("\n"),
        html: this.verificationHtml(input.verificationUrl),
      });
      this.logger.log(
        `email.verification.sent userId=${input.userId} messageId=${result.messageId || "unknown"}`,
      );
      return { status: "sent" };
    } catch (error) {
      const reason = error instanceof Error ? error.name : "UnknownError";
      this.logger.error(
        `email.verification.failed userId=${input.userId} reason=${reason}`,
      );
      return { status: "failed" };
    }
  }

  private verificationHtml(verificationUrl: string) {
    const safeUrl = this.escapeHtml(verificationUrl);
    return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f6f8;color:#172033;font-family:Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;padding:32px 20px">
      <div style="background:#ffffff;border:1px solid #d5dae2;padding:32px">
        <p style="margin:0 0 8px;color:#173b63;font-weight:700">CodeNest</p>
        <h1 style="margin:0 0 16px;font-size:28px">Verify your email</h1>
        <p style="line-height:1.6">Confirm your email address to sign in and begin learning on CodeNest.</p>
        <p style="margin:28px 0">
          <a href="${safeUrl}" style="display:inline-block;background:#173b63;color:#ffffff;padding:12px 20px;text-decoration:none;font-weight:700">Verify email</a>
        </p>
        <p style="line-height:1.6">This link expires in 24 hours. If the button does not work, copy this URL:</p>
        <p style="overflow-wrap:anywhere"><a href="${safeUrl}">${safeUrl}</a></p>
        <p style="margin-top:24px;color:#3f4b5d">If you did not create this account, you can ignore this email.</p>
      </div>
    </div>
  </body>
</html>`;
  }

  private escapeHtml(value: string) {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }
}
