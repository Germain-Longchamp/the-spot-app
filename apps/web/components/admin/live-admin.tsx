"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminDenied } from "@/components/admin/admin-login";
import { createClient } from "@/lib/supabase/client";

function useSignOut() {
  const router = useRouter();
  return async () => {
    await createClient().auth.signOut();
    router.refresh();
  };
}

/** The admin's frame, signed in for real. */
export function LiveAdminShell({ email, children }: { email: string; children: ReactNode }) {
  return (
    <AdminShell base="/admin" email={email} onSignOut={useSignOut()}>
      {children}
    </AdminShell>
  );
}

export function LiveAdminDenied({ email }: { email: string | null }) {
  return <AdminDenied email={email} onSignOut={useSignOut()} />;
}
