import { createBrowserClient } from "@supabase/ssr";
import { env } from "@/lib/env";

/**
 * The admin's client in the browser: its session lives in cookies, which the
 * middleware and the server pages read (lib/supabase/server.ts).
 */
export function createAdminBrowserClient() {
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
