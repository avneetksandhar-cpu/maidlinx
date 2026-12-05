const TEST_SECRET_PREFIXES = ["sk_test_", "rk_test_"] as const;
const LIVE_SECRET_PREFIXES = ["sk_live_", "rk_live_"] as const;
const TEST_PUBLISHABLE_PREFIX = "pk_test_";
const LIVE_PUBLISHABLE_PREFIX = "pk_live_";

export type StripeEnv = {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  mode: "test" | "live";
};

export function livePaymentsFlagEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.ENABLE_LIVE_PAYMENTS === "true";
}

export function assertStripeTestMode(secretKey: string): void {
  if (LIVE_SECRET_PREFIXES.some((prefix) => secretKey.startsWith(prefix))) {
    throw new Error("Live Stripe keys are blocked. Use test-mode keys only.");
  }
  if (!TEST_SECRET_PREFIXES.some((prefix) => secretKey.startsWith(prefix))) {
    throw new Error("STRIPE_SECRET_KEY must be a Stripe test key (sk_test_ or rk_test_).");
  }
}

function secretMode(secretKey: string): "test" | "live" | null {
  if (TEST_SECRET_PREFIXES.some((prefix) => secretKey.startsWith(prefix))) return "test";
  if (LIVE_SECRET_PREFIXES.some((prefix) => secretKey.startsWith(prefix))) return "live";
  return null;
}

/**
 * Resolve Stripe credentials by environment.
 *
 * - Preview / default: TEST keys only (`pk_test_` + `sk_test_`|`rk_test_` + `whsec_`).
 * - Production live: only when `ENABLE_LIVE_PAYMENTS=true` and matching `pk_live_` + `sk_live_`|`rk_live_`.
 *
 * Never put TEST keys on Production when live payments are enabled.
 * Never enable live mode with TEST keys (and never the reverse).
 */
export function readStripeEnv(
  env: Record<string, string | undefined> = process.env,
): { ok: true; value: StripeEnv } | { ok: false; error: string } {
  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? "";
  const publishableKey = env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() ?? "";
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  const liveFlag = livePaymentsFlagEnabled(env);

  if (!secretKey || !publishableKey || !webhookSecret) {
    return {
      ok: false,
      error:
        "Stripe keys are not configured (STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET).",
    };
  }

  if (!webhookSecret.startsWith("whsec_")) {
    return { ok: false, error: "STRIPE_WEBHOOK_SECRET must start with whsec_." };
  }

  const mode = secretMode(secretKey);
  if (!mode) {
    return {
      ok: false,
      error: "STRIPE_SECRET_KEY must be sk_test_/rk_test_ or sk_live_/rk_live_.",
    };
  }

  if (mode === "live") {
    if (!liveFlag) {
      return {
        ok: false,
        error: "Live Stripe keys require ENABLE_LIVE_PAYMENTS=true.",
      };
    }
    if (!publishableKey.startsWith(LIVE_PUBLISHABLE_PREFIX)) {
      return {
        ok: false,
        error: "Live mode requires NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY to be pk_live_.",
      };
    }
    return {
      ok: true,
      value: { secretKey, publishableKey, webhookSecret, mode: "live" },
    };
  }

  // TEST mode path — used by Preview/staging. Reject if live flag is on (misconfig).
  if (liveFlag) {
    return {
      ok: false,
      error:
        "ENABLE_LIVE_PAYMENTS=true requires live Stripe keys (pk_live_ / sk_live_|rk_live_). For TEST, set ENABLE_LIVE_PAYMENTS=false on Preview only.",
    };
  }
  if (!publishableKey.startsWith(TEST_PUBLISHABLE_PREFIX)) {
    return { ok: false, error: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY must be a pk_test_ key." };
  }

  return {
    ok: true,
    value: { secretKey, publishableKey, webhookSecret, mode: "test" },
  };
}

export function stripeConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return readStripeEnv(env).ok;
}
