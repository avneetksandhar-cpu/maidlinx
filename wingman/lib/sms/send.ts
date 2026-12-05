import { createTwilioMessage, twilioConfigured } from "@/lib/sms/twilio";

export type SmsSendResult =
  | { sent: true; providerId: string }
  | { sent: false; reason: "not_configured" | "provider_error"; detail?: string };

/**
 * Send one transactional SMS via Twilio.
 * Soft-fails when TWILIO_* env is missing/invalid — never throws.
 */
export async function sendTransactionalSms(input: { to: string; body: string }): Promise<SmsSendResult> {
  if (!twilioConfigured()) return { sent: false, reason: "not_configured" };
  return createTwilioMessage(input);
}
