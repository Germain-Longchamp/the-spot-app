"use client";

import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import type { PurgeOutcome } from "@/components/admin/event-purge";
import type { ExportOutcome } from "@/components/admin/photo-export";
import type { SheetActions } from "@/components/admin/event-sheet";
import type { CreateOutcome } from "@/components/admin/create-event-form";
import {
  stateOf,
  type AdminEvent,
  type AdminEventRow,
  type CreateEventInput,
  type FrameStyle,
} from "@/lib/admin/events";
import { validateEventInput } from "@/lib/admin/events-input";
import type { EventOverview } from "@/lib/admin/overview";
import { AMBIANCE_IDS, ambianceOf } from "@/lib/print/ambiances";
import { BAND, cleanLine } from "@/lib/print/layout";

export const DEMO_ID = "11111111-1111-4111-8111-111111111111";

const KINDS = ["Mariage", "Salon", "Anniversaire", "Soirée", "Séminaire", "Gala"];
const PLACES = ["Lyon", "Nantes", "Bordeaux", "Lille", "Annecy", "Rennes", "Marseille"];

/** The paper and colour of a new event: as the database's defaults (SCRUM-85). */
const DEFAULT_STYLE: FrameStyle = { background: "white", backgroundPath: null, textColor: "raspberry" };

function demoEvent(): AdminEvent {
  return {
    id: DEMO_ID,
    name: "Salon démo",
    eventDate: "2027-01-15",
    open: true,
    accessPath: "/e/jeton-du-salon-0123456789abcdef0123",
    shortCode: "BQYJ8M",
    createdAt: "2026-11-04T10:00:00Z",
    frameTitle: null,
    frameFont: "inter",
    frameStyle: { ...DEFAULT_STYLE },
    photoFilters: true,
    photoImport: false,
    frameTitleLocked: false,
    frameAmbiance: "classique",
    offeredAmbiances: [],
    purging: false,
    purgedAt: null,
  };
}

/** 44 more events, of every state: enough for pages, search and filters. */
function otherEvents(): AdminEvent[] {
  return Array.from({ length: 44 }, (_, i) => {
    const n = i + 1;
    const day = String((n % 28) + 1).padStart(2, "0");
    const month = String((n % 12) + 1).padStart(2, "0");
    const year = n % 3 === 0 ? 2026 : 2027;
    const closed = n % 4 === 0;
    return {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      name: `${KINDS[n % KINDS.length]} ${PLACES[n % PLACES.length]} ${n}`,
      eventDate: n % 11 === 0 ? null : `${year}-${month}-${day}`,
      open: !closed,
      accessPath: `/e/jeton-${n}-0123456789abcdef0123456789`,
      shortCode: `EV${String(n).padStart(4, "0")}`,
      createdAt: `2026-10-${String((n % 28) + 1).padStart(2, "0")}T10:00:00Z`,
      frameTitle: null,
      frameFont: "inter",
      frameStyle: { ...DEFAULT_STYLE },
      photoFilters: true,
      photoImport: false,
      frameTitleLocked: false,
      frameAmbiance: "classique",
      offeredAmbiances: [],
      purging: n === 8,
      purgedAt: n === 12 || n === 24 ? "2026-12-01T10:00:00Z" : null,
    };
  });
}

/** Made-up figures, the same on every visit. */
export function fakeOverview(event: AdminEvent): EventOverview {
  if (event.id === DEMO_ID) {
    return {
      photos: 12,
      published: 7,
      guests: 9,
      prints: { done: 8, waiting: 2, failed: 1, cancelled: 0 },
      printLimit: 50,
      remaining: 39,
      lastActivity: "2027-01-15T13:02:00Z",
      agentLastSeen: "2027-01-15T13:05:00Z",
      printerState: "ready",
      printerOnline: true,
    };
  }
  const n = Number.parseInt(event.id.slice(-4), 10) || 0;
  const photos = (n * 7) % 60;
  return {
    photos,
    published: Math.floor(photos / 2),
    guests: Math.ceil(photos / 3),
    prints: { done: Math.floor(photos / 2), waiting: 0, failed: n % 5 === 0 ? 1 : 0, cancelled: 0 },
    printLimit: null,
    remaining: null,
    lastActivity: photos ? `2026-12-${String((n % 28) + 1).padStart(2, "0")}T15:00:00Z` : null,
    agentLastSeen: null,
    printerState: null,
    printerOnline: false,
  };
}

export const toRow = (event: AdminEvent): AdminEventRow => {
  const o = fakeOverview(event);
  return {
    id: event.id,
    name: event.name,
    eventDate: event.eventDate,
    state: stateOf(event),
    shortCode: event.shortCode,
    photos: o.photos,
    prints: o.prints.done,
    lastActivity: o.lastActivity,
  };
};

/** A stand-in photo: its bytes say which one it is, the test reads them back. */
const fakePhoto = (n: number) => `data:image/jpeg;base64,${btoa(`photo ${n}`)}`;

/** The test switches, read once from the first address opened. */
interface Modes {
  export: string | null;
  purge: string | null;
  /** ?ambiance=refus: the session has expired. */
  ambiance: string | null;
  /** ?fond=reseau: the first image does not reach the server (SCRUM-85). */
  fond: string | null;
  filtres: string | null;
  /** ?import=refus: the session has expired; ?import=reseau: not saved. */
  import: string | null;
  verrou: string | null;
  evenement: string | null;
  evenements: string | null;
  chiffres: string | null;
  liste: string | null;
}

interface Store {
  events: AdminEvent[];
  modes: Modes;
  onCreate: (input: CreateEventInput) => Promise<CreateOutcome>;
  actions: SheetActions;
}

const Context = createContext<Store | null>(null);

export function useDevAdmin(): Store {
  const store = useContext(Context);
  if (!store) throw new Error("outside the dev admin");
  return store;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** As the server, recording what reached it, so tests can count calls. */
export function DevAdminStore({ children }: { children: ReactNode }) {
  // Read once mounted: the server has no address to read, both renders agree.
  const [modes, setModes] = useState<Modes | null>(null);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const read: Modes = {
      export: params.get("export"),
      purge: params.get("purge"),
      ambiance: params.get("ambiance"),
      fond: params.get("fond"),
      filtres: params.get("filtres"),
      import: params.get("import"),
      verrou: params.get("verrou"),
      evenement: params.get("evenement"),
      evenements: params.get("evenements"),
      chiffres: params.get("chiffres"),
      liste: params.get("liste"),
    };
    const demo = demoEvent();
    // ?evenement=ferme | purge-inachevee | purge: the demo event in that state.
    if (read.evenement) {
      demo.open = false;
      demo.purging = read.evenement === "purge-inachevee";
      demo.purgedAt = read.evenement === "purge" ? "2027-07-20T10:00:00Z" : null;
    }
    setEvents(read.evenements === "aucun" ? [] : [demo, ...otherEvents()]);
    setModes(read);
  }, []);
  const byKey = useRef(new Map<string, AdminEvent>());
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const [calls, setCalls] = useState(0);
  const [titles, setTitles] = useState<string[]>([]);
  const [ambianceCalls, setAmbianceCalls] = useState<string[]>([]);
  const [offeredCalls, setOfferedCalls] = useState<string[]>([]);
  const [imageCalls, setImageCalls] = useState<string[]>([]);
  const [filterCalls, setFilterCalls] = useState<string[]>([]);
  const [importCalls, setImportCalls] = useState<string[]>([]);
  const [lockCalls, setLockCalls] = useState<string[]>([]);
  const imageFailures = useRef(0);
  const [purges, setPurges] = useState(0);
  const [resets, setResets] = useState(0);

  const update = (id: string, change: Partial<AdminEvent>) =>
    setEvents((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e)));

  const store = useMemo<Store | null>(
    () => !modes ? null : ({
      events,
      modes,
      async onCreate(input) {
        setCalls((n) => n + 1);
        const message = validateEventInput(input);
        if (message) return { kind: "invalid", message };
        await wait(300);
        const existing = byKey.current.get(input.creationKey);
        if (existing) return { kind: "existing", event: existing, operatorPath: "/operateur/lien-op-2" };
        const event: AdminEvent = {
          id: crypto.randomUUID(),
          name: input.name.trim(),
          eventDate: input.date || null,
          open: true,
          accessPath: `/e/jeton-${byKey.current.size + 1}-0123456789abcdef0123456789`,
          shortCode: "MARI23",
          createdAt: new Date().toISOString(),
          frameTitle: null,
          frameFont: "inter",
          frameStyle: { ...DEFAULT_STYLE },
          photoFilters: true,
          photoImport: false,
          frameTitleLocked: false,
          frameAmbiance: "classique",
          offeredAmbiances: [],
          purging: false,
          purgedAt: null,
        };
        byKey.current.set(input.creationKey, event);
        setEvents((list) => [event, ...list]);
        return { kind: "created", event, operatorPath: "/operateur/lien-op-1" };
      },
      actions: {
        async onReset() {
          setResets((n) => n + 1);
          return { operatorPath: "/operateur/lien-op-nouveau" };
        },
        /** As the server: cleaned, 30 characters at most, empty for the name. */
        async onFrameTitle(eventId, title) {
          const clean = cleanLine(title, BAND.line1);
          if (Array.from(clean).length > 30) {
            return { kind: "invalid", message: "Le texte est trop long (30 caractères au plus)." };
          }
          await wait(200);
          setTitles((list) => [...list, clean]);
          update(eventId, { frameTitle: clean || null });
          return { kind: "applied", frameTitle: clean || null };
        },
        /** ?ambiance=refus: the session has expired. */
        async onFrameAmbiance(eventId: string, ambiance: string) {
          await wait(200);
          if (modes.ambiance === "refus") return { kind: "denied" as const };
          const id = ambianceOf(ambiance);
          const current = eventsRef.current.find((e) => e.id === eventId);
          if (!id || !current || (id === "personnalisee" && !current.frameStyle.backgroundPath)) {
            return { kind: "error" as const };
          }
          setAmbianceCalls((list) => [...list, id]);
          update(eventId, { frameAmbiance: id });
          return { kind: "applied" as const, frameAmbiance: id };
        },
        async onOfferedAmbiances(eventId: string, ambiances: string[]) {
          await wait(200);
          if (modes.ambiance === "refus") return { kind: "denied" as const };
          const list = AMBIANCE_IDS.filter((id) => ambiances.includes(id));
          setOfferedCalls((calls) => [...calls, list.join(",") || "aucune"]);
          update(eventId, { offeredAmbiances: list });
          return { kind: "applied" as const, offeredAmbiances: list };
        },
        /** As the server: a new name each time, ink for a light image. ?fond=reseau: the first one fails. */
        async onAmbianceImage(eventId: string, form: FormData) {
          await wait(200);
          const image = form.get("image");
          if (!(image instanceof Blob) || image.size === 0) return { kind: "error" as const };
          if (modes.fond === "reseau" && imageFailures.current++ === 0) return { kind: "error" as const };
          const backgroundPath = `${eventId}/frame-background/${crypto.randomUUID()}.jpg`;
          const url = URL.createObjectURL(image);
          const makeDefault = form.get("makeDefault") === "true";
          setImageCalls((list) => [...list, makeDefault ? "image:defaut" : "image"]);
          const current = eventsRef.current.find((e) => e.id === eventId);
          if (!current) return { kind: "error" as const };
          update(eventId, {
            frameStyle: { ...current.frameStyle, background: "image", backgroundPath, textColor: "ink" },
            frameBackgroundUrl: url,
            ...(makeDefault ? { frameAmbiance: "personnalisee" as const } : {}),
          });
          return {
            kind: "applied" as const,
            backgroundPath,
            textColor: "ink" as const,
            backgroundUrl: url,
            frameAmbiance: makeDefault ? ("personnalisee" as const) : null,
          };
        },
        /** ?filtres=refus: the session has expired; ?filtres=reseau: not saved. */
        async onPhotoFilters(eventId, enabled) {
          await wait(200);
          if (modes.filtres === "refus") return { kind: "denied" };
          if (modes.filtres === "reseau") return { kind: "error" };
          setFilterCalls((list) => [...list, String(enabled)]);
          update(eventId, { photoFilters: enabled });
          return { kind: "applied", photoFilters: enabled };
        },
        async onPhotoImport(eventId, enabled) {
          await wait(200);
          if (modes.import === "refus") return { kind: "denied" };
          if (modes.import === "reseau") return { kind: "error" };
          setImportCalls((list) => [...list, String(enabled)]);
          update(eventId, { photoImport: enabled });
          return { kind: "applied", photoImport: enabled };
        },
        /** ?verrou=refus: the session has expired. */
        async onFrameTitleLock(eventId, locked) {
          await wait(200);
          if (modes.verrou === "refus") return { kind: "denied" };
          setLockCalls((list) => [...list, String(locked)]);
          update(eventId, { frameTitleLocked: locked });
          return { kind: "applied", frameTitleLocked: locked };
        },
        /** ?export=empty | denied | missing (the 2nd file is gone from Storage). */
        async onExport(): Promise<ExportOutcome> {
          await wait(200);
          if (modes.export === "empty") return { kind: "empty" };
          if (modes.export === "denied") return { kind: "denied" };
          const folder = "salon-demo-2027-01-15";
          return {
            kind: "ready",
            zipName: `${folder}.zip`,
            files: [
              { name: `${folder}/001-10h02m11.jpg`, url: fakePhoto(1) },
              {
                name: `${folder}/002-10h05m40.jpg`,
                url: modes.export === "missing" ? "/dev/admin/introuvable.jpg" : fakePhoto(2),
              },
              { name: `${folder}/003-11h30m00.jpg`, url: fakePhoto(3) },
            ],
          };
        },
        /** ?purge=interrompue: files left; ?purge=ouvert: reopened meanwhile. */
        async onPurge(eventId, confirmName): Promise<PurgeOutcome> {
          setPurges((n) => n + 1);
          await wait(300);
          if (modes.purge === "ouvert") return { kind: "open" };
          const event = eventsRef.current.find((e) => e.id === eventId);
          if (!event || confirmName.trim() !== event.name) return { kind: "wrong_name" };
          if (modes.purge === "interrompue") {
            update(eventId, { purging: true });
            return { kind: "interrupted" };
          }
          update(eventId, {
            name: "Événement purgé",
            purging: false,
            purgedAt: new Date().toISOString(),
          });
          return { kind: "purged", report: { photos: 3, prints: 2, guests: 2, files: 5 } };
        },
      },
    }),
    [events, modes]
  );

  if (!store) return null;
  return (
    <Context.Provider value={store}>
      <p data-testid="create-calls" className="sr-only">{calls}</p>
      <p data-testid="purge-calls" className="sr-only">{purges}</p>
      <p data-testid="reset-calls" className="sr-only">{resets}</p>
      <p data-testid="frame-title-calls" className="sr-only">{titles.join("|")}</p>
      <p data-testid="ambiance-calls" className="sr-only">{ambianceCalls.join("|")}</p>
      <p data-testid="offered-calls" className="sr-only">{offeredCalls.join("|")}</p>
      <p data-testid="ambiance-image-calls" className="sr-only">{imageCalls.join("|")}</p>
      <p data-testid="photo-filters-calls" className="sr-only">{filterCalls.join("|")}</p>
      <p data-testid="photo-import-calls" className="sr-only">{importCalls.join("|")}</p>
      <p data-testid="frame-title-lock-calls" className="sr-only">{lockCalls.join("|")}</p>
      <AdminShell base="/dev/admin" email="equipe@example.com" onSignOut={() => undefined}>
        {children}
      </AdminShell>
    </Context.Provider>
  );
}
