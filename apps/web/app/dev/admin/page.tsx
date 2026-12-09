"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** As /admin: the list, keeping the test switches of the address. */
export default function DevAdminPage() {
  const router = useRouter();
  useEffect(() => router.replace(`/dev/admin/evenements${window.location.search}`), [router]);
  return null;
}
