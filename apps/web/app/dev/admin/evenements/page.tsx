"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { EventsList } from "@/components/admin/events-list";
import { parseListQuery, PAGE_SIZE } from "@/lib/admin/list-query";
import { toRow, useDevAdmin } from "../dev-store";

/** The list as the database answers it: same search, filters, sort and pages. */
export default function DevEventsPage() {
  return (
    <Suspense>
      <DevEvents />
    </Suspense>
  );
}

function DevEvents() {
  const { events, modes, onCreate } = useDevAdmin();
  const params = useSearchParams();
  const query = useMemo(() => parseListQuery(new URLSearchParams(params.toString())), [params]);

  const page = useMemo(() => {
    if (modes.liste === "erreur") return null;
    const search = query.search.trim().toLowerCase();
    const rows = events
      .map(toRow)
      .filter((row) => !search || row.name.toLowerCase().includes(search) || row.shortCode.toLowerCase() === search)
      .filter((row) => !query.state || row.state === query.state);
    const created = new Map(events.map((e) => [e.id, e.createdAt]));
    rows.sort((a, b) => {
      if (query.sort === "name") return a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
      if (query.sort === "activity") return (b.lastActivity ?? "").localeCompare(a.lastActivity ?? "");
      return (
        (b.eventDate ?? "").localeCompare(a.eventDate ?? "") ||
        (created.get(b.id) ?? "").localeCompare(created.get(a.id) ?? "")
      );
    });
    return {
      total: rows.length,
      events: rows.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE),
    };
  }, [events, modes.liste, query]);

  return <EventsList base="/dev/admin" query={query} page={page} onCreate={onCreate} />;
}
