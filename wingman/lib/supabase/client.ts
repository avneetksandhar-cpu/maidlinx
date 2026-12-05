/** Intentionally unused. Identity is Neon Postgres + httpOnly wm_session — not Supabase. */
export function createClient(): never {
  throw new Error("Supabase is not used. Use Neon + wm_session.");
}
