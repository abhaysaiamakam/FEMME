
const MAILPIT_BASE_URL = 'http://localhost:8025';

interface MailpitMessageSummary {
  ID: string;
  Subject: string;
  Created: string;
  To: Array<{
    Address: string;
  }>;
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function mailpitRequest<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT_BASE_URL}${path}`);

  if (!response.ok) {
    throw new Error(
      `Mailpit request failed: HTTP ${response.status}`,
    );
  }

  return response.json() as Promise<T>;
}

export async function waitForVerificationEmail(
  email: string,
  receivedAfter: Date,
  timeoutMs = 15_000,
): Promise<MailpitMessage> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const result = await mailpitRequest<{
      messages: MailpitMessageSummary[];
    }>('/api/v1/messages');

    const match = result.messages?.find((message) =>
      message.Created &&
      new Date(message.Created).getTime() >= receivedAfter.getTime() &&
      message.To?.some(
        (recipient) =>
          recipient.Address.toLowerCase() === email.toLowerCase(),
      ) &&
      message.Subject === 'Verify your FEMME account',
    );

    if (match) {
      return mailpitRequest<MailpitMessage>(
        `/api/v1/message/${encodeURIComponent(match.ID)}`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(
    `Verification email was not received for ${email}`,
  );
}

export function extractVerificationToken(
  message: MailpitMessage,
): string {
  const candidates = [message.Text, message.HTML];

  for (const content of candidates) {
    const match = content.match(
      /#token=([A-Za-z0-9_-]{40,128})/,
    );

    if (match) {
      return match[1];
    }
  }

  throw new Error(
    'Verification token was not found in the email.',
  );
}

/** Waits for a message with the given subject (any FEMME email). */
export async function waitForEmail(
  email: string,
  subject: string,
  receivedAfter: Date,
  timeoutMs = 15_000,
): Promise<MailpitMessage> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const result = await mailpitRequest<{ messages: MailpitMessageSummary[] }>('/api/v1/messages');

    const match = result.messages?.find(
      (message) =>
        message.Created &&
        new Date(message.Created).getTime() >= receivedAfter.getTime() &&
        message.To?.some((recipient) => recipient.Address.toLowerCase() === email.toLowerCase()) &&
        message.Subject === subject,
    );

    if (match) {
      return mailpitRequest<MailpitMessage>(`/api/v1/message/${encodeURIComponent(match.ID)}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Email "${subject}" was not received for ${email}`);
}

/** Lists subjects delivered to an address after a point in time. */
export async function emailsTo(email: string, receivedAfter: Date): Promise<string[]> {
  const result = await mailpitRequest<{ messages: MailpitMessageSummary[] }>('/api/v1/messages');

  return (result.messages ?? [])
    .filter(
      (message) =>
        new Date(message.Created).getTime() >= receivedAfter.getTime() &&
        message.To?.some((recipient) => recipient.Address.toLowerCase() === email.toLowerCase()),
    )
    .map((message) => message.Subject);
}

export const PASSWORD_RESET_SUBJECT = 'Reset your FEMME password';
