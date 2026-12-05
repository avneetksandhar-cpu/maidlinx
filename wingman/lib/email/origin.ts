export function publicOriginFromEnv(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  return "https://wingman-ecru-rho.vercel.app";
}
