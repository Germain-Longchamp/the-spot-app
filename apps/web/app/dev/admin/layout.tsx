import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { DevAdminStore } from "./dev-store";

// Test pages: the real admin space needs a Supabase session, out of reach of
// browser tests. Same screens, with made-up data kept while navigating.
// Never served in production.
export default function DevAdminLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <DevAdminStore>{children}</DevAdminStore>;
}
