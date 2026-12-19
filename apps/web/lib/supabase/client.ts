import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { GUEST_SESSION_KEY, guestSessionStorage } from "@/lib/supabase/guest-storage";

let browserClient: SupabaseClient | null = null;

/**
 * The guests' client: anonymous session in the page's memory and localStorage,
 * never in a cookie (see guest-storage.ts). One per page, like before.
 * The admin pages use lib/supabase/admin-browser.ts.
 */
export function createClient(): SupabaseClient {
  if (browserClient) return browserClient;
  const client = createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      storage: guestSessionStorage,
      storageKey: GUEST_SESSION_KEY,
      persistSession: true,
      autoRefreshToken: true,
      // Guests never come back from a sign-in link.
      detectSessionInUrl: false,
    },
  });
  if (typeof window !== "undefined") browserClient = client;
  return client;
}
