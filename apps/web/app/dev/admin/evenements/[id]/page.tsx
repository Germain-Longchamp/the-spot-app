"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { DEFAULT_TAB } from "@/components/admin/nav";

export default function DevEventPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => router.replace(`/dev/admin/evenements/${id}/${DEFAULT_TAB}`), [id, router]);
  return null;
}
