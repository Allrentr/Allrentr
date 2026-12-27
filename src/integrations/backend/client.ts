import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// Fallbacks to prevent blank-screen crashes if VITE_* env injection fails.
// (These values are publishable and safe to ship.)
const FALLBACK_PROJECT_ID = "nbwjiuozgosslvozhzic";
const FALLBACK_URL = `https://${FALLBACK_PROJECT_ID}.supabase.co`;
const FALLBACK_PUBLISHABLE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5id2ppdW96Z29zc2x2b3poemljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE5NzMyOTAsImV4cCI6MjA3NzU0OTI5MH0.8zrxRk6Ena3ki6Ym0YZtZlAzUSekDIk1gP3ZdTm15GI";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || FALLBACK_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || FALLBACK_PUBLISHABLE_KEY;

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  },
});
