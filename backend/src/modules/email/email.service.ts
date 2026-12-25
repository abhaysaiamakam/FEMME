
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

import { demoWithoutEmail } from '../demo/demo-mode.js';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporter: Transporter;

  constructor(private readonly configService: ConfigService) {
    // a demonstration copy without email: messages are made and dropped, and nothing leaves this computer
    if (demoWithoutEmail()) {
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
      return;
    }

    const host = this.configService.getOrThrow<string>('SMTP_HOST');
    const port = Number(
      this.configService.getOrThrow<string>('SMTP_PORT'),
    );
    const secure =
      this.configService.get<string>('SMTP_SECURE') === 'true';

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SMTP_PORT must be a valid TCP port.');
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async sendVerificationEmail(
    recipient: string,
    rawToken: string,
  ): Promise<void> {
    const appBaseUrl =
      this.configService.getOrThrow<string>('APP_BASE_URL');

    const sender =
      this.configService.getOrThrow<string>('SMTP_FROM');

    const verificationUrl = new URL(
      '/auth/verify-email',
      appBaseUrl,
    );

    // The fragment is not sent in HTTP requests or normal server access logs.
    verificationUrl.hash = new URLSearchParams({
      token: rawToken,
    }).toString();

    try {
      await this.transporter.sendMail({
        from: sender,
        to: recipient,
        subject: 'Verify your FEMME account',
        text: [
          'Welcome to FEMME.',
          '',
          'Please verify your email address using this link:',
          verificationUrl.toString(),
          '',
          'This verification link expires in 30 minutes.',
          'If you did not create this account, you can ignore this email.',
        ].join('\n'),
        html: `
          <!doctype html>
          <html lang="en">
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>Verify your FEMME account</title>
            </head>
            <body style="margin:0;padding:32px;background:#f8f7f7;font-family:Arial,sans-serif;color:#242124;">
              <main style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border-radius:16px;">
                <h1 style="margin-top:0;">Welcome to FEMME</h1>
                <p>One Platform. Every Stage of Women's Health.</p>
                <p>Please verify your email address to activate your account.</p>
                <p style="margin:28px 0;">
                  <a
                    href="${verificationUrl.toString()}"
                    style="display:inline-block;padding:14px 24px;background:#a52b45;color:#ffffff;text-decoration:none;border-radius:8px;"
                  >
                    Verify email address
                  </a>
                </p>
                <p style="font-size:13px;color:#666;">
                  This link expires in 30 minutes. If you did not create this account,
                  you can ignore this email.
                </p>
              </main>
            </body>
          </html>
        `,
      });

      this.logger.log('Verification email accepted by the SMTP server.');
    } catch {
      this.logger.error('Verification email delivery failed.');

      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable. Please try again later.',
      );
    }
  }

  /**
   * Password reset link (IDN-034). Like verification links, the token is in
   * the URL fragment so it never reaches server or proxy access logs.
   */
  async sendPasswordResetEmail(
    recipient: string,
    rawToken: string,
    ttlMinutes: number,
  ): Promise<void> {
    const appBaseUrl =
      this.configService.getOrThrow<string>('APP_BASE_URL');
    const sender = this.configService.getOrThrow<string>('SMTP_FROM');

    const resetUrl = new URL('/auth/reset-password', appBaseUrl);
    resetUrl.hash = new URLSearchParams({ token: rawToken }).toString();

    try {
      await this.transporter.sendMail({
        from: sender,
        to: recipient,
        subject: 'Reset your FEMME password',
        text: [
          'We received a request to reset the password for your FEMME account.',
          '',
          'Reset your password using this link:',
          resetUrl.toString(),
          '',
          `This link expires in ${ttlMinutes} minutes and can be used once.`,
          'Resetting your password signs you out on every device.',
          'If you did not ask for this, you can ignore this email; your password is unchanged.',
        ].join('\n'),
        html: `
          <!doctype html>
          <html lang="en">
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>Reset your FEMME password</title>
            </head>
            <body style="margin:0;padding:32px;background:#f8f7f7;font-family:Arial,sans-serif;color:#242124;">
              <main style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border-radius:16px;">
                <h1 style="margin-top:0;">Reset your password</h1>
                <p>We received a request to reset the password for your FEMME account.</p>
                <p style="margin:28px 0;">
                  <a
                    href="${resetUrl.toString()}"
                    style="display:inline-block;padding:14px 24px;background:#a52b45;color:#ffffff;text-decoration:none;border-radius:8px;"
                  >
                    Reset password
                  </a>
                </p>
                <p style="font-size:13px;color:#666;">
                  This link expires in ${ttlMinutes} minutes and can be used once.
                  Resetting your password signs you out on every device. If you did
                  not ask for this, you can ignore this email.
                </p>
              </main>
            </body>
          </html>
        `,
      });

      this.logger.log('Password reset email accepted by the SMTP server.');
    } catch {
      this.logger.error('Password reset email delivery failed.');

      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable. Please try again later.',
      );
    }
  }

  /** Reactivation link (M2.7, D15). Content-free: no name and nothing about her; the token is in the fragment. */
  async sendReactivationEmail(recipient: string, rawToken: string, ttlMinutes: number): Promise<void> {
    const url = new URL('/auth/reactivate', this.configService.getOrThrow<string>('APP_BASE_URL'));
    url.hash = new URLSearchParams({ token: rawToken }).toString();

    try {
      await this.transporter.sendMail({
        from: this.configService.getOrThrow<string>('SMTP_FROM'),
        to: recipient,
        subject: 'Reactivate your FEMME account',
        text: [
          'We received a request to reactivate your FEMME account.',
          '',
          'Reactivate it using this link:',
          url.toString(),
          '',
          `This link expires in ${ttlMinutes} minutes and can be used once.`,
          'If you did not ask for this, you can ignore this email; the account stays deactivated.',
        ].join('\n'),
      });
      this.logger.log('Reactivation email accepted by the SMTP server.');
    } catch {
      this.logger.error('Reactivation email delivery failed.');
      throw new ServiceUnavailableException('Email delivery is temporarily unavailable. Please try again later.');
    }
  }

  /** Deletion notices (M2.7). Content-free: a date at most; no name and nothing about her. */
  sendDeletionScheduledEmail(recipient: string, effectiveAt: Date): Promise<void> {
    return this.notice(recipient, 'Your FEMME account is scheduled for deletion', [
      `Your account and data will be deleted on ${effectiveAt.toISOString().slice(0, 10)}.`,
      'Until then you can sign in, download your data, or cancel the deletion.',
      'If you did not ask for this, sign in now, cancel it and change your password.',
    ]);
  }

  sendDeletionReminderEmail(recipient: string, effectiveAt: Date): Promise<void> {
    return this.notice(recipient, 'Your FEMME account will be deleted soon', [
      `Your account and data will be deleted on ${effectiveAt.toISOString().slice(0, 10)}.`,
      'This is the last chance to download your data or to cancel.',
    ]);
  }

  sendDeletionCompletedEmail(recipient: string): Promise<void> {
    return this.notice(recipient, 'Your FEMME account has been deleted', [
      'Your account and data have been deleted.',
      'Copies in backups are removed when the backups expire.',
    ]);
  }

  /** The weekly reminder to clinical reviewers (M3.2 D12): counts only, never a title or a text. */
  sendGovernanceDigestEmail(recipient: string, counts: Record<string, number>): Promise<void> {
    return this.notice(recipient, 'FEMME governance: reviews are due', [
      'Items needing attention:',
      ...Object.entries(counts).map(([what, count]) => `${what}: ${count}`),
      'Sign in to the governance tools to see them.',
    ]);
  }

  /** A notification (M8.1): title and lines come from a versioned template, never from a caller's text. */
  sendNotificationEmail(recipient: string, title: string, lines: readonly string[]): Promise<void> {
    return this.notice(recipient, title, [...lines]);
  }

  private async notice(recipient: string, subject: string, lines: string[]): Promise<void> {
    try {
      await this.transporter.sendMail({ from: this.configService.getOrThrow<string>('SMTP_FROM'), to: recipient, subject, text: lines.join('\n') });
      this.logger.log('Account notice accepted by the SMTP server.');
    } catch {
      this.logger.error('Account notice delivery failed.');
      throw new ServiceUnavailableException('Email delivery is temporarily unavailable. Please try again later.');
    }
  }

  /** Staff invitation (M1.4). The token travels in the URL fragment. */
  async sendStaffInvitationEmail(recipient: string, rawToken: string, ttlHours: number): Promise<void> {
    const appBaseUrl = this.configService.getOrThrow<string>('APP_BASE_URL');
    const sender = this.configService.getOrThrow<string>('SMTP_FROM');

    const url = new URL('/staff/invitation', appBaseUrl);
    url.hash = new URLSearchParams({ token: rawToken }).toString();

    try {
      await this.transporter.sendMail({
        from: sender,
        to: recipient,
        subject: 'Your FEMME staff account invitation',
        text: [
          'You have been invited to a FEMME staff account.',
          '',
          'Set your password and authenticator app using this link:',
          url.toString(),
          '',
          `This link expires in ${ttlHours} hours and can be used once.`,
          'If you did not expect this invitation, contact your FEMME administrator.',
        ].join('\n'),
      });

      this.logger.log('Staff invitation email accepted by the SMTP server.');
    } catch {
      this.logger.error('Staff invitation email delivery failed.');

      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable. Please try again later.',
      );
    }
  }
}

