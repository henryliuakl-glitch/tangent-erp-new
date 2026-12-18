"use client";

import { createClient } from "@/lib/supabase/client";

/** Ends the session and drops cached pages so a signed-out device cannot reopen finance screens. */
export async function signOutErp() {
  try {
    await createClient().auth.signOut();
  } catch {
    // Still clear local copies if the network sign-out fails.
  }
  try {
    window.localStorage.removeItem("tangent-auth-session-backup");
  } catch {
    // Storage can be blocked in private browsing.
  }
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // Cache Storage is optional; the session cookie is already cleared.
  }
  window.location.replace("/login");
}
