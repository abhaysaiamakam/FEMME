import { Injectable } from '@nestjs/common';

/** What to render for one notification, looked up at the moment it is shown or sent; nothing of it is stored. */
export interface ResolvedContent {
  type: string;
  version: number;
  when: Date;
  timeZone: string;
  values?: Record<string, string>;
}

/**
 * Rules for a type that is time-critical (M8.2): it is held and recorded, never postponed to later, it is not counted in
 * the daily limit, and its content comes from the module that owns the subject.
 */
export interface TimedNotificationType {
  /** An email still unsent this long after the notification was made is dropped. */
  expiresAfterMs: number;
  emailAllowedInQuietHours(userId: string): Promise<boolean>;
  /** Null when there is nothing left to send. */
  forEmail(subjectRef: string, userId: string): Promise<ResolvedContent | null>;
  /** Shown only to the signed-in owner. */
  inApp(subjectRef: string, userId: string): Promise<ResolvedContent | null>;
}

@Injectable()
export class NotificationContentRegistry {
  private readonly types = new Map<string, TimedNotificationType>();

  register(type: string, rules: TimedNotificationType): void {
    this.types.set(type, rules);
  }

  timedTypes(): string[] {
    return [...this.types.keys()];
  }

  get(type: string): TimedNotificationType | undefined {
    return this.types.get(type);
  }
}
