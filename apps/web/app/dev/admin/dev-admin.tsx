"use client";

import { useEffect, useState } from "react";
import { AdminEvents } from "@/components/admin/admin-events";
import type { PurgeOutcome } from "@/components/admin/event-purge";
import type { ExportOutcome } from "@/components/admin/photo-export";
import type { AdminEvent, CreateEventInput, FrameFontResult, FrameTitleResult } from "@/lib/admin/events";
import { BAND, cleanLine, frameFontOf } from "@/lib/print/layout";
import { validateEventInput } from "@/lib/admin/events-input";

const start: AdminEvent[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Salon démo",
    eventDate: "2027-01-15",
    open: true,
    accessPath: "/e/jeton-du-salon-0123456789abcdef0123",
    shortCode: "BQYJ8M",
    createdAt: "2026-11-04T10:00:00Z",
    frameTitle: null,
    frameFont: "inter",
    purging: false,
    purgedAt: null,
  },
];

/** A stand-in photo: its bytes say which one it is, the test reads them back. */
const fakePhoto = (n: number) => `data:image/jpeg;base64,${btoa(`photo ${n}`)}`;

/**
 * As the server, chosen by ?export= in the address: three photos (default),
 * "empty", "denied", or "missing" (the 2nd file is gone from Storage).
 */
async function onExport(): Promise<ExportOutcome> {
  const mode = new URLSearchParams(window.location.search).get("export");
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (mode === "empty") return { kind: "empty" };
  if (mode === "denied") return { kind: "denied" };
  const folder = "salon-demo-2027-01-15";
  return {
    kind: "ready",
    zipName: `${folder}.zip`,
    files: [
      { name: `${folder}/001-10h02m11.jpg`, url: fakePhoto(1) },
      {
        name: `${folder}/002-10h05m40.jpg`,
        url: mode === "missing" ? "/dev/admin/introuvable.jpg" : fakePhoto(2),
      },
      { name: `${folder}/003-11h30m00.jpg`, url: fakePhoto(3) },
    ],
  };
}

/** Records what reached the "server", so tests can count creations. */
export function DevAdmin() {
  const [events, setEvents] = useState(start);
  const [byKey] = useState(() => new Map<string, AdminEvent>());
  const [calls, setCalls] = useState(0);
  const [titles, setTitles] = useState<string[]>([]);
  const [fonts, setFonts] = useState<string[]>([]);
  const [purges, setPurges] = useState(0);

  // ?evenement=ferme | purge-inachevee | purge: the event in that state.
  useEffect(() => {
    const state = new URLSearchParams(window.location.search).get("evenement");
    if (!state) return;
    setEvents((list) =>
      list.map((event) => ({
        ...event,
        open: false,
        purging: state === "purge-inachevee",
        purgedAt: state === "purge" ? "2027-07-20T10:00:00Z" : null,
      })),
    );
  }, []);

  /**
   * As the server: the typed name must match. ?purge=interrompue: files left;
   * ?purge=ouvert: the event was reopened meanwhile.
   */
  async function onPurge(eventId: string, confirmName: string): Promise<PurgeOutcome> {
    setPurges((n) => n + 1);
    const mode = new URLSearchParams(window.location.search).get("purge");
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (mode === "ouvert") return { kind: "open" };
    const event = events.find((e) => e.id === eventId);
    if (!event || confirmName.trim() !== event.name) return { kind: "wrong_name" };
    if (mode === "interrompue") {
      setEvents((list) => list.map((e) => (e.id === eventId ? { ...e, purging: true } : e)));
      return { kind: "interrupted" };
    }
    setEvents((list) =>
      list.map((e) =>
        e.id === eventId ? { ...e, name: "Événement purgé", purging: false, purgedAt: new Date().toISOString() } : e,
      ),
    );
    return { kind: "purged", report: { photos: 3, prints: 2, guests: 2, files: 5 } };
  }

  /** As the server: cleaned, 30 characters at most, empty for the name. */
  async function onFrameTitle(_eventId: string, title: string): Promise<FrameTitleResult> {
    const clean = cleanLine(title, BAND.line1);
    if (Array.from(clean).length > 30) {
      return { kind: "invalid", message: "Le texte est trop long (30 caractères au plus)." };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    setTitles((list) => [...list, clean]);
    return { kind: "applied", frameTitle: clean || null };
  }

  /** As the server; ?police=refus: the session has expired. */
  async function onFrameFont(eventId: string, font: string): Promise<FrameFontResult | { kind: "denied" }> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (new URLSearchParams(window.location.search).get("police") === "refus") return { kind: "denied" };
    const frameFont = frameFontOf(font);
    setFonts((list) => [...list, frameFont]);
    setEvents((list) => list.map((e) => (e.id === eventId ? { ...e, frameFont } : e)));
    return { kind: "applied", frameFont };
  }

  async function onCreate(input: CreateEventInput) {
    setCalls((n) => n + 1);
    const message = validateEventInput(input);
    if (message) return { kind: "invalid" as const, message };
    await new Promise((resolve) => setTimeout(resolve, 300));
    const existing = byKey.get(input.creationKey);
    if (existing) {
      return { kind: "existing" as const, event: existing, operatorPath: "/operateur/lien-op-2" };
    }
    const event: AdminEvent = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      eventDate: input.date || null,
      open: true,
      accessPath: `/e/jeton-${byKey.size + 1}-0123456789abcdef0123456789`,
      shortCode: "MARI23",
      createdAt: new Date().toISOString(),
      frameTitle: null,
      frameFont: "inter",
      purging: false,
      purgedAt: null,
    };
    byKey.set(input.creationKey, event);
    setEvents((list) => [event, ...list]);
    return { kind: "created" as const, event, operatorPath: "/operateur/lien-op-1" };
  }

  return (
    <>
      <p data-testid="create-calls" className="sr-only">
        {calls}
      </p>
      <p data-testid="purge-calls" className="sr-only">
        {purges}
      </p>
      <p data-testid="frame-title-calls" className="sr-only">
        {titles.join("|")}
      </p>
      <p data-testid="frame-font-calls" className="sr-only">
        {fonts.join("|")}
      </p>
      <AdminEvents
        events={events}
        email="equipe@example.com"
        onCreate={onCreate}
        onReset={async () => ({ operatorPath: "/operateur/lien-op-nouveau" })}
        onFrameTitle={onFrameTitle}
        onFrameFont={onFrameFont}
        onExport={onExport}
        onPurge={onPurge}
        onSignOut={() => undefined}
      />
    </>
  );
}
