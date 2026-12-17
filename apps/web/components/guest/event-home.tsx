import Link from "next/link";
import type { ReactNode } from "react";
import { HomePrintNotice } from "@/components/guest/home-print-notice";
import { PhotoInfoLink, PhotoInfoNotice } from "@/components/guest/photo-info";
import { ErrorMessage } from "@/components/ui/error-message";
import {
  CameraIcon,
  ChevronRightIcon,
  GalleryIcon,
} from "@/components/ui/icons";
import { ICON_SIZE, IconTile } from "@/components/ui/icon-tile";
import { Logo } from "@/components/ui/logo";
import type { GuestEvent } from "@/lib/guest/enter-event";
import { galleryCountText } from "@/lib/guest/gallery";

interface Props {
  event: GuestEvent;
  token: string;
  onTakePhoto?: () => void;
  /** SCRUM-92: given only when the event allows importing a photo. */
  onImportPhoto?: () => void;
  importing?: boolean;
  importError?: string | null;
  /** The guest's prints, under the two actions (SCRUM-57). */
  banner?: ReactNode;
  /** Photos behind the gallery entry; null while unknown. */
  galleryCount?: number | null;
  /** Shown at the end, so the main actions stay first on screen. */
  children?: ReactNode;
}

/** "21 janvier 2027": the date as entered, whatever the phone's time zone. */
export function eventDateText(date: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * The one main action of the home (SCRUM-73, Germain 2026-12-09), Alison's
 * button (SCRUM-57), first on screen down to a 320 x 568 phone. Importing a
 * photo, when the event allows it, is only a text link under it (SCRUM-92).
 */
function TakePhoto({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-variant="primary"
      className="flex min-h-[88px] items-center gap-4 rounded-[20px] bg-accent p-5 text-left text-on-accent shadow-lift transition-transform duration-150 active:scale-[0.97]"
    >
      <IconTile tint="bg-surface/20">
        <CameraIcon size={ICON_SIZE} />
      </IconTile>
      <span className="flex flex-col gap-0.5">
        <span className="text-lg font-bold">Prendre une photo</span>
        <span className="text-[13px] opacity-90">Avec l&apos;appareil de votre téléphone</span>
      </span>
    </button>
  );
}

export function EventHome({
  event,
  token,
  onTakePhoto,
  onImportPhoto,
  importing = false,
  importError = null,
  banner,
  galleryCount = null,
  children,
}: Props) {
  const open = event.galleryEnabled && event.galleryVisible;
  const count = galleryCount === null ? null : galleryCountText(galleryCount, open ? "shared" : "mine");
  const galleryHint = event.galleryEnabled && !open
    ? ["Dévoilée plus tard", count].filter(Boolean).join(" · ")
    : count;

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-md animate-screen-in flex-col gap-5 px-4 pb-8 pt-3">
      <div className="flex flex-col items-center gap-2 text-center">
        {/* Smaller than the charter allows for the full logo: Germain's
            decision, so the actions come first on screen (SCRUM-67). */}
        <Logo height={120} belowCharterMinimum />
        {event.eventDate && (
          <span data-testid="event-date" className="text-xs uppercase tracking-[0.18em] text-muted">
            {eventDateText(event.eventDate)}
          </span>
        )}
        <h1 className="break-words text-[1.75rem] font-bold leading-tight text-accent">{event.name}</h1>
        <p className="text-muted">
          Prenez une photo : on l&apos;imprime pour vous.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <TakePhoto onClick={onTakePhoto} />
        {onImportPhoto && (
          // SCRUM-92: never as strong as « Prendre une photo »: no fill, no
          // icon, smaller text, but still 44 px to touch.
          <button
            type="button"
            data-testid="import-link"
            onClick={onImportPhoto}
            disabled={importing}
            aria-busy={importing}
            className="min-h-11 self-center px-3 text-sm font-semibold text-accent underline underline-offset-4 disabled:no-underline disabled:opacity-70"
          >
            {importing ? "Ouverture de la photo…" : "ou importer depuis vos photos"}
          </button>
        )}
      </div>

      {importError && <ErrorMessage>{importError}</ErrorMessage>}

      {/* Only when printing is down: nothing when all is well (SCRUM-70). */}
      <HomePrintNotice eventId={event.id} />

      {banner}

      {/* Under the actions: read on the way, it never pushes them down (SCRUM-34). */}
      <PhotoInfoNotice token={token} />

      <div className="flex-1" />

      {/* The one way to every photo, the guest's own included (SCRUM-63):
          always there, even while the gallery is closed or off. */}
      <Link
        href={`/e/${token}/galerie`}
        className="flex min-h-16 items-center gap-3.5 rounded-2xl border border-divider bg-surface px-4 py-3 transition-transform active:scale-[0.98]"
      >
        <IconTile tint="bg-background text-accent">
          <GalleryIcon size={ICON_SIZE} />
        </IconTile>
        <span className="flex flex-1 flex-col">
          <span className="font-semibold">
            {event.galleryEnabled ? "Voir la galerie" : "Vos photos"}
          </span>
          {galleryHint && (
            <span data-testid="gallery-count" className="text-[13px] text-muted">
              {galleryHint}
            </span>
          )}
        </span>
        <ChevronRightIcon size={20} className="shrink-0 text-muted" />
      </Link>

      {children}

      <PhotoInfoLink token={token} />
    </main>
  );
}
