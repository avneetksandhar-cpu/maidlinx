import { isE164 } from "@/lib/sms/phone";
import { twilioConfigured } from "@/lib/sms/twilio";

/** Company inbox. Twilio signup, receipts, and booking notices use this address. */
export const WINGMAN_ACCOUNT_EMAIL = "wingmanworldgroup@gmail.com";

/** True when TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER (E.164) are set. */
export function smsProviderConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return twilioConfigured(env);
}

/** Anderson's call number. Never inferred. Absent until set in the server environment. */
export function wingmanBusinessPhone(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.WINGMAN_BUSINESS_PHONE?.trim() ?? "";
  return isE164(value) ? value : null;
}

export function wingmanNotifyTarget(env: Record<string, string | undefined> = process.env): { channel: "sms" | "email"; to: string } | null {
  const channel = env.WINGMAN_NOTIFY_CHANNEL?.trim().toLowerCase();
  const to = env.WINGMAN_NOTIFY_TO?.trim() ?? "";
  if (channel === "sms" && isE164(to)) return { channel: "sms", to };
  if (channel === "email" && to.includes("@")) return { channel: "email", to };
  return { channel: "email", to: WINGMAN_ACCOUNT_EMAIL };
}
