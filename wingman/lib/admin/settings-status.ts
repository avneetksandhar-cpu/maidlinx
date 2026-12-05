import { readStripeEnv } from "@/lib/payments/env";
import { readTwilioEnv } from "@/lib/sms/twilio";

/** Integration status from environment PRESENCE only. Never returns a secret value. */
export type IntegrationStatus = {
  stripe: { configured: boolean; mode: "test" | "live" | null; missing: string[]; invalid: string | null };
  ticketmaster: { configured: boolean; missing: string[] };
  email: { configured: boolean; missing: string[] };
  sms: { configured: boolean; missing: string[]; invalid: string | null };
  eventSyncSecret: { configured: boolean };
};

type Env = Record<string, string | undefined>;

const has = (env: Env, key: string) => Boolean(env[key]?.trim());

export function integrationStatus(env: Env = process.env): IntegrationStatus {
  const stripe = readStripeEnv(env);
  const stripeMissing = ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET"].filter((k) => !has(env, k));
  const tmMissing = has(env, "TICKETMASTER_API_KEY") ? [] : ["TICKETMASTER_API_KEY"];
  const mailMissing = ["RESEND_API_KEY", "EMAIL_FROM"].filter((k) => !has(env, k));
  const twilio = readTwilioEnv(env);
  return {
    stripe: { configured: stripe.ok, mode: stripe.ok ? stripe.value.mode : null, missing: stripe.ok ? [] : stripeMissing, invalid: !stripe.ok && stripeMissing.length === 0 ? stripe.error : null },
    ticketmaster: { configured: tmMissing.length === 0, missing: tmMissing },
    email: { configured: mailMissing.length === 0, missing: mailMissing },
    sms: {
      configured: twilio.ok,
      missing: twilio.ok ? [] : twilio.missing,
      invalid: twilio.ok ? null : twilio.invalid,
    },
    eventSyncSecret: { configured: has(env, "EVENT_SYNC_SECRET") },
  };
}
