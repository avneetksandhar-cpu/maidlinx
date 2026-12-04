import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client for Storage uploads/deletes.
 * Uses the service role — never import this module from client components.
 * Auth remains Neon + wm_session; this client must not be used for Supabase Auth.
 */
export function createSupabaseStorageAdmin(
  env: Record<string, string | undefined> = process.env,
): SupabaseClient | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRole = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRole) return null;
  return createClient(url, serviceRole, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
