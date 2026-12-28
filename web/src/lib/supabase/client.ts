"use client";

import { createBrowserClient } from "@supabase/ssr";
import { supabaseAuthOptions } from "@/lib/supabase/auth-options";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { retryFetch } from "@/lib/supabase/retry-fetch";

export function createClient() {
  const { url, anonKey } = getSupabaseEnv();
  return createBrowserClient(url, anonKey, {
    global: { fetch: retryFetch },
    auth: supabaseAuthOptions,
  });
}
