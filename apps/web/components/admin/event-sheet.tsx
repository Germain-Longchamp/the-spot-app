"use client";

import QRCode from "qrcode";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DENIED, FAILED } from "@/components/admin/create-event-form";
import { EventPurge, reportText, type PurgeOutcome } from "@/components/admin/event-purge";
import type {
  AmbianceImageOutcome,
  FrameAmbianceOutcome,
  OfferedAmbiancesOutcome,
} from "@/components/admin/ambiance-picker";
import type { FrameTitleLockOutcome } from "@/components/admin/frame-title-lock-toggle";
import type { PhotoFiltersOutcome } from "@/components/admin/photo-filters-toggle";
import type { PhotoImportOutcome } from "@/components/admin/photo-import-toggle";
import { FrameTitleForm, type FrameTitleOutcome } from "@/components/admin/frame-title-form";
import { EVENT_TABS, eventHref, freshLinkKey, LIST_VIEW_KEY, type EventTab } from "@/components/admin/nav";
import { OperatorLink, type ResetOutcome } from "@/components/admin/operator-link";
import { PhotoExport, type ExportOutcome } from "@/components/admin/photo-export";
import { AdminButton } from "@/components/admin/ui/button";
import { DangerZone } from "@/components/admin/ui/danger-zone";
import { AdminSection } from "@/components/admin/ui/section";
import { SidePanel } from "@/components/admin/ui/side-panel";
import { StatCard } from "@/components/admin/ui/stat-card";
import { StateBadge } from "@/components/admin/ui/state-badge";
import { TabNav } from "@/components/admin/ui/tabs";
import { GuestAccess } from "@/components/operator/guest-access";
import { ChevronLeftIcon, CopyIcon, QrIcon } from "@/components/ui/icons";
import { stateOf, type AdminEvent } from "@/lib/admin/events";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import { PRINTER_STATE_TEXT, type EventOverview } from "@/lib/admin/overview";
import type { PurgeReport } from "@/lib/admin/purge";

export interface SheetActions {
  onReset: (eventId: string) => Promise<ResetOutcome>;
  onFrameTitle: (eventId: string, title: string) => Promise<FrameTitleOutcome>;
  onFrameAmbiance: (eventId: string, ambiance: string) => Promise<FrameAmbianceOutcome>;
  onOfferedAmbiances: (eventId: string, ambiances: string[]) => Promise<OfferedAmbiancesOutcome>;
  onAmbianceImage: (eventId: string, form: FormData) => Promise<AmbianceImageOutcome>;
  onPhotoFilters: (eventId: string, enabled: boolean) => Promise<PhotoFiltersOutcome>;
  onPhotoImport: (eventId: string, enabled: boolean) => Promise<PhotoImportOutcome>;
  onFrameTitleLock: (eventId: string, locked: boolean) => Promise<FrameTitleLockOutcome>;
  onExport: (eventId: string) => Promise<ExportOutcome>;
  onPurge: (eventId: string, confirmName: string) => Promise<PurgeOutcome>;
}

/**
 * One event (SCRUM-74): its name, date and state, two quick actions, then a
 * tab per need, each at its own address. The blocks inside are the ones of
 * the former single page, moved as they were (SCRUM-33, 35, 49, 62, 72).
 */
export function EventSheet({
  base,
  event,
  tab,
  overview,
  actions,
}: {
  base: string;
  event: AdminEvent;
  tab: EventTab;
  /** Read for the overview only; "error" when it could not be read. */
  overview?: EventOverview | "error" | null;
  actions: SheetActions;
}) {
  const router = useRouter();
  const [listHref, setListHref] = useState(`${base}/evenements`);
  // Kept here: the page reloads the event after a purge, the report stays.
  const [report, setReport] = useState<PurgeReport | null>(null);
  // The operator link of a new event, shown once (only its hash is stored).
  const [operatorPath, setOperatorPath] = useState<string | null>(null);
  const state = report ? "purged" : stateOf(event);

  useEffect(() => {
    setListHref(`${base}/evenements${sessionStorage.getItem(LIST_VIEW_KEY) ?? ""}`);
    const key = freshLinkKey(event.id);
    const fresh = sessionStorage.getItem(key);
    if (fresh) {
      sessionStorage.removeItem(key);
      setOperatorPath(fresh);
    }
  }, [base, event.id]);

  // After a change, the server's version of the event.
  const refreshing =
    <T,>(run: () => Promise<T>) =>
    async () => {
      const outcome = await run();
      router.refresh();
      return outcome;
    };

  return (
    <>
      <Link href={listHref} className="inline-flex min-h-10 items-center gap-1 self-start text-sm font-semibold text-muted hover:text-foreground">
        <ChevronLeftIcon size={18} />
        Retour à la liste
      </Link>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="break-words text-2xl font-semibold">{event.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>{event.eventDate ? formatDate(event.eventDate) : "Sans date"}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{event.shortCode}</span>
            <StateBadge state={state} />
          </div>
        </div>
        {state !== "purged" && <QuickActions event={event} />}
      </header>

      {operatorPath && state !== "purged" && <OperatorLink path={operatorPath} />}

      {state === "purged" ? (
        <PurgedSheet event={event} report={report} />
      ) : (
        <>
          <TabNav
            label="Rubriques de l'événement"
            tabs={EVENT_TABS.map((t) => ({ href: eventHref(base, event.id, t.slug), label: t.label, current: t.slug === tab }))}
          />
          <div className="flex flex-col gap-4" data-testid={`tab-${tab}`}>
            {tab === "vue-d-ensemble" && <OverviewTab overview={overview ?? "error"} />}
            {tab === "acces" && (
              <AccessTab
                event={event}
                onReset={async () => {
                  const outcome = await actions.onReset(event.id);
                  if (outcome && "operatorPath" in outcome) {
                    setOperatorPath(outcome.operatorPath);
                    return null;
                  }
                  return outcome && "kind" in outcome ? DENIED : FAILED;
                }}
              />
            )}
            {tab === "tirage" && (
              <FrameTitleForm
                event={event}
                onSave={(title) => refreshing(() => actions.onFrameTitle(event.id, title))()}
                onSaveAmbiance={(id) => refreshing(() => actions.onFrameAmbiance(event.id, id))()}
                onSaveOffered={(ids) => refreshing(() => actions.onOfferedAmbiances(event.id, ids))()}
                onSaveImage={(form) => refreshing(() => actions.onAmbianceImage(event.id, form))()}
                onSavePhotoFilters={(enabled) => refreshing(() => actions.onPhotoFilters(event.id, enabled))()}
                onSavePhotoImport={(enabled) => refreshing(() => actions.onPhotoImport(event.id, enabled))()}
                onSaveTitleLock={(locked) => refreshing(() => actions.onFrameTitleLock(event.id, locked))()}
              />
            )}
            {tab === "donnees" && (
              <>
                <div className="rounded-xl bg-surface">
                  <PhotoExport onExport={() => actions.onExport(event.id)} />
                </div>
                <DangerZone>
                  <EventPurge
                    event={event}
                    onPurge={(confirmName) => refreshing(() => actions.onPurge(event.id, confirmName))()}
                    onPurged={setReport}
                  />
                </DangerZone>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

/** Copy the guests' link, show the QR code: what is asked for most. */
function QuickActions({ event }: { event: AdminEvent }) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setUrl(`${window.location.origin}${event.accessPath}`), [event.accessPath]);

  useEffect(() => {
    if (!showQr || !url || qr) return;
    QRCode.toDataURL(url, { errorCorrectionLevel: "H", width: 1024, margin: 4 }).then(setQr, () => setQr(null));
  }, [showQr, url, qr]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Lien invité copié.");
    } catch {
      setMessage("Copie impossible ici : le lien est dans l'onglet Accès.");
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <AdminButton icon={<CopyIcon size={16} />} onClick={copy} disabled={!url}>
          Copier le lien invité
        </AdminButton>
        <AdminButton icon={<QrIcon size={16} />} onClick={() => setShowQr(true)}>
          Afficher le QR code
        </AdminButton>
      </div>
      <p role="status" aria-live="polite" className="text-sm empty:hidden">
        {message}
      </p>
      <SidePanel open={showQr} title="QR code des invités" onClose={() => setShowQr(false)}>
        <div className="flex flex-col items-center gap-3 text-center">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR code d'accès des invités" data-testid="quick-qr" className="w-full max-w-xs rounded-xl border border-divider" />
          ) : (
            <div className="aspect-square w-full max-w-xs animate-soft-pulse rounded-xl bg-background" />
          )}
          <p className="text-sm text-muted">Code de secours</p>
          <p className="font-mono text-2xl font-semibold tracking-widest">{event.shortCode}</p>
        </div>
      </SidePanel>
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** The basic figures (SCRUM-74): numbers and dates, no photo, no guest. */
function OverviewTab({ overview }: { overview: EventOverview | "error" }) {
  const o = overview === "error" ? null : overview;
  return (
    <>
      {!o && (
        <p role="status" className="rounded-xl border border-border bg-surface p-3 text-sm text-muted">
          Les chiffres ne peuvent pas être lus pour le moment. Rechargez la page dans un instant.
        </p>
      )}
      <AdminSection title="Photos et invités">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard testId="stat-photos" label="Photos" value={o?.photos ?? null} hint={o ? `dont ${o.published} dans la galerie` : undefined} />
          <StatCard testId="stat-guests" label="Invités" value={o?.guests ?? null} />
          <StatCard
            testId="stat-activity"
            label="Dernière activité"
            value={o ? (o.lastActivity ? formatDateTime(o.lastActivity) : "Aucune") : null}
          />
        </dl>
      </AdminSection>
      <AdminSection title="Tirages">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <StatCard testId="stat-done" label="Imprimés" value={o?.prints.done ?? null} />
          <StatCard testId="stat-waiting" label="En attente" value={o?.prints.waiting ?? null} />
          <StatCard testId="stat-failed" label="En échec" value={o?.prints.failed ?? null} />
          <StatCard testId="stat-cancelled" label="Annulés" value={o?.prints.cancelled ?? null} />
          <StatCard
            testId="stat-remaining"
            label="Impressions restantes"
            value={o ? (o.remaining ?? "Sans limite") : null}
            hint={o?.printLimit != null ? `sur ${plural(o.printLimit, "impression")}` : undefined}
          />
        </dl>
      </AdminSection>
      <AdminSection title="Impression">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <StatCard
            testId="stat-agent"
            label="Ordinateur d'impression"
            value={o ? (o.agentLastSeen ? formatDateTime(o.agentLastSeen) : "Jamais connecté") : null}
            hint={o?.agentLastSeen ? "dernier signe de vie" : undefined}
          />
          <StatCard
            testId="stat-printer"
            label="Imprimante"
            value={o ? (o.printerOnline ? "Disponible" : "Indisponible") : null}
            hint={o?.printerState ? `état transmis : ${PRINTER_STATE_TEXT[o.printerState] ?? o.printerState}` : undefined}
          />
        </dl>
      </AdminSection>
    </>
  );
}

function AccessTab({ event, onReset }: { event: AdminEvent; onReset: () => Promise<string | null> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    setBusy(true);
    setConfirming(false);
    setError(await onReset());
    setBusy(false);
  }

  return (
    <>
      <GuestAccess accessPath={event.accessPath} shortCode={event.shortCode} eventOpen={event.open} />
      <AdminSection
        title="Panneau opérateur"
        description="Son lien n'est affiché qu'une fois, à sa création. Perdu : créez-en un nouveau."
      >
        {confirming ? (
          <div role="alertdialog" aria-label="Confirmer le nouveau lien" className="flex flex-col gap-2 rounded-lg bg-accent-soft p-3">
            <p className="text-sm">
              Créer un nouveau lien opérateur ? L&apos;ancien cessera aussitôt de marcher, y compris sur la tablette du
              salon.
            </p>
            <div className="flex flex-wrap gap-2">
              <AdminButton variant="primary" onClick={reset}>
                Créer un nouveau lien
              </AdminButton>
              <AdminButton onClick={() => setConfirming(false)}>Garder l&apos;ancien</AdminButton>
            </div>
          </div>
        ) : (
          <AdminButton loading={busy} onClick={() => setConfirming(true)} className="self-start">
            Nouveau lien opérateur…
          </AdminButton>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </AdminSection>
    </>
  );
}

/** Read only: nothing left to set (SCRUM-35). */
function PurgedSheet({ event, report }: { event: AdminEvent; report: PurgeReport | null }) {
  return (
    <div role="status" data-testid="purge-report" className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 text-sm">
      {report && <p className="font-semibold">{reportText(report)}</p>}
      <p className="text-muted">
        Toutes les données de cet événement ont été supprimées
        {event.purgedAt ? ` le ${formatDate(event.purgedAt)}` : ""}. Son QR code ne mène plus à rien.
      </p>
    </div>
  );
}
