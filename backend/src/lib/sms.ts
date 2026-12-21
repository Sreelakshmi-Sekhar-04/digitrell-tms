import { env } from '../config/env';

/** Result of one SMS: `sent` false when no gateway is set or it refused the message. */
export interface SmsResult {
  sent: boolean;
  /** Development only (no gateway): the text, so the screens can show what would have been sent. */
  devText: string | null;
}

/** True when an SMS gateway is configured. */
export const smsConfigured = () => !!env.smsWebhookUrl;

/**
 * Sends one SMS through the configured HTTP gateway (POST { to, message }). Never throws: a failed SMS must not
 * fail the business action; the caller records whether it went. Without a gateway, development returns the text.
 */
export async function sendSms(to: string, message: string): Promise<SmsResult> {
  if (!env.smsWebhookUrl) return { sent: false, devText: env.isProduction ? null : message };
  try {
    const res = await fetch(env.smsWebhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.smsWebhookToken ? { Authorization: `Bearer ${env.smsWebhookToken}` } : {}),
      },
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(8000),
    });
    return { sent: res.ok, devText: null };
  } catch {
    return { sent: false, devText: null };
  }
}
