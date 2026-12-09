import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminLogin } from "@/components/admin/admin-login";
import { LiveAdminDenied, LiveAdminShell } from "@/components/admin/live-admin";
import { adminSession } from "@/lib/admin/access";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Espace admin · The Spot Memories",
  robots: { index: false, follow: false },
};

/**
 * The admin's frame (SCRUM-74). Each page checks the session again before
 * reading anything: a layout does not stop its page from running.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await adminSession();
  if (session.kind === "signed_out") return <AdminLogin />;
  if (session.kind === "not_allowed") return <LiveAdminDenied email={session.email} />;
  return <LiveAdminShell email={session.user.email ?? ""}>{children}</LiveAdminShell>;
}
