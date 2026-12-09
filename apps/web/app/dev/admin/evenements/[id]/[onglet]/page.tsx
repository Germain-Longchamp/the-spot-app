"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { EventNotFound } from "@/components/admin/event-not-found";
import { EventSheet } from "@/components/admin/event-sheet";
import { DEFAULT_TAB, isEventTab } from "@/components/admin/nav";
import { fakeOverview, useDevAdmin } from "../../../dev-store";

export default function DevEventTabPage() {
  const { id, onglet } = useParams<{ id: string; onglet: string }>();
  const router = useRouter();
  const { events, modes, actions } = useDevAdmin();
  const event = events.find((e) => e.id === id);

  useEffect(() => {
    if (!isEventTab(onglet)) router.replace(`/dev/admin/evenements/${id}/${DEFAULT_TAB}`);
  }, [id, onglet, router]);

  if (!isEventTab(onglet)) return null;
  if (!event) return <EventNotFound base="/dev/admin" />;
  // ?chiffres=erreur: the figures cannot be read.
  const overview = onglet === "vue-d-ensemble" ? (modes.chiffres === "erreur" ? "error" : fakeOverview(event)) : null;
  return <EventSheet base="/dev/admin" event={event} tab={onglet} overview={overview} actions={actions} />;
}
