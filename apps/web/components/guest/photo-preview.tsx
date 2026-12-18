"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MyPrints } from "@/components/guest/my-prints";
import { Screen } from "@/components/guest/screen";
import { PrintPreview } from "@/components/guest/print-preview";
import { PrintZoom } from "@/components/guest/print-zoom";
import { PrinterStatus } from "@/components/printer-status";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { AmbianceSwatch } from "@/components/ui/ambiance-swatch";
import { BookmarkIcon, CameraIcon, GalleryIcon, LockIcon, PrinterIcon } from "@/components/ui/icons";
import { AMBIANCES, ambianceLook, type AmbianceId } from "@/lib/print/ambiances";
import { sendPhoto } from "@/lib/guest/send-photo";
import { PhotoFilters } from "@/components/guest/photo-filters";
import { filterPhoto, type PhotoFilter } from "@/lib/guest/photo-filters";
import {
  BAND,
  cleanLine,
  FrameBackground,
  FrameFont,
  FrameText,
  FrameTextColor,
  stripUnprintable,
} from "@/lib/print/layout";
import { unavailableMessages } from "@/lib/print/availability";
import { printRequestMessages } from "@/lib/print/request-print";
import { usePrintRequest } from "@/lib/print/use-print-request";
import { createClient } from "@/lib/supabase/client";


const failure =
  "Votre photo n'a pas pu être envoyée. Vérifiez votre connexion, puis réessayez.";
const closed = "Cet événement est terminé : votre photo n'a pas été envoyée.";

type Stage = "review" | "sending" | "done";

/** Spaces tidied, nothing unprintable; the capitals of line 2 are only a style. */
const tidy = (text: string) => cleanLine(text, BAND.line1);

/** Long enough to read two short lines. */
const GALLERY_HINT_MS = 4000;

const NO_AMBIANCES: AmbianceId[] = [];

interface Props {
  photo: Blob;
  eventId: string;
  guestId: string;
  galleryEnabled: boolean;
  galleryVisible: boolean;
  /** Printed in the band below the photo (SCRUM-60, 62). */
  frameTitle: string;
  /** The title's font on the print (SCRUM-72); none: Inter. */
  frameFont?: FrameFont;
  /** The paper and its image, the texts' colour (SCRUM-85); none: white, raspberry. */
  frameBackground?: FrameBackground;
  frameBackgroundPath?: string | null;
  frameTextColor?: FrameTextColor;
  /** The row of filters (SCRUM-86); off when the admin turned them off. */
  photoFilters?: boolean;
  /** The title is the organiser's: the guest writes only line 2 (SCRUM-87). */
  frameTitleLocked?: boolean;
  /** The event's default ambiance and the others offered (SCRUM-89); none: the event's own style. */
  frameAmbiance?: AmbianceId | null;
  offeredAmbiances?: AmbianceId[];
  /** Link to the gallery, where the guest finds all their photos (SCRUM-63). */
  galleryHref?: string;
  /** Back to the event home. */
  onDone: () => void;
  /** Straight to the camera, for the next photo. */
  onAnother?: () => void;
  /** To "Vos tirages", the queue of the guest's prints (SCRUM-95). */
  onOpenPrints?: () => void;
}

/**
 * From the photo just taken to the end of the flow, one screen per step:
 * review, sending, done. Nothing leaves the phone before the guest chooses.
 */
export function PhotoPreview({
  photo,
  eventId,
  guestId,
  galleryEnabled,
  galleryVisible,
  frameTitle,
  frameFont,
  frameBackground,
  frameBackgroundPath,
  frameTextColor,
  photoFilters = true,
  frameTitleLocked = false,
  frameAmbiance = null,
  offeredAmbiances = NO_AMBIANCES,
  galleryHref,
  onDone,
  onAnother,
  onOpenPrints,
}: Props) {
  // The event's image, read through the guest's own rights (SCRUM-85). Not
  // read: the preview shows white paper; the print is made by the server.
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  useEffect(() => {
    // Also for « Personnalisée », default or offered (SCRUM-89).
    if (!frameBackgroundPath) return;
    let active = true;
    createClient()
      .storage.from("photos")
      .createSignedUrl(frameBackgroundPath, 3600)
      .then(({ data }) => active && setBackgroundUrl(data?.signedUrl ?? null))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [frameBackgroundPath]);
  const [url, setUrl] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("review");
  // Shared by default; the guest can untick it (Germain, 2026-11-11, SCRUM-63).
  const [published, setPublished] = useState(galleryEnabled);
  const [progress, setProgress] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printed, setPrinted] = useState(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  // The guest's texts for the band (SCRUM-61): line 1 starts with the event's
  // frame text; emptied, the print takes it back.
  // Locked (SCRUM-87): always the organiser's title; the server keeps it too.
  const [ownLine1, setLine1] = useState(frameTitle);
  const line1 = frameTitleLocked ? frameTitle : ownLine1;
  const [line2, setLine2] = useState("");
  const [editing, setEditing] = useState(false);
  // The ambiances the guest may choose (SCRUM-89): the default one first, then
  // those offered; « Personnalisée » only with its image. One alone: no choice.
  const ambiances = useMemo<AmbianceId[]>(
    () =>
      frameAmbiance
        ? [
            frameAmbiance,
            ...offeredAmbiances.filter(
              (id) => id !== frameAmbiance && (id !== "personnalisee" || Boolean(frameBackgroundPath))
            ),
          ]
        : [],
    [frameAmbiance, offeredAmbiances, frameBackgroundPath]
  );
  const [chosenAmbiance, setAmbiance] = useState<AmbianceId | null>(null);
  const ambiance = chosenAmbiance ?? frameAmbiance;
  const custom = useMemo(
    () => ({ textColor: frameTextColor ?? ("raspberry" as const), imageUrl: backgroundUrl }),
    [frameTextColor, backgroundUrl]
  );
  // The print as it will come out: the ambiance's light paper, colour and
  // font; an event without ambiance: its own style (SCRUM-85).
  const look = useMemo(
    () =>
      ambiance
        ? ambianceLook(ambiance, custom)
        : {
            background: frameBackground,
            textColor: frameTextColor,
            font: frameFont,
            backgroundSrc: frameBackground === "image" ? backgroundUrl : null,
          },
    [ambiance, custom, frameBackground, frameTextColor, frameFont, backgroundUrl]
  );
  const frame = useMemo<FrameText>(
    () => ({
      line1: tidy(line1) || frameTitle,
      line2: tidy(line2) || null,
      font: look.font,
      background: look.background,
      textColor: look.textColor,
    }),
    [line1, line2, frameTitle, look]
  );
  const closeZoom = useCallback(() => setZoomed(false), []);
  const [galleryHint, setGalleryHint] = useState(false);
  useEffect(() => {
    if (!galleryHint) return;
    const timer = setTimeout(() => setGalleryHint(false), GALLERY_HINT_MS);
    return () => clearTimeout(timer);
  }, [galleryHint]);

  // Fixed for this photo: pressing twice, or again after a failure, can only
  // ever produce one photo. A ref also stops a double tap before any render.
  const photoId = useMemo(() => crypto.randomUUID(), []);
  const sent = useRef(false);
  const sending = useRef<Promise<boolean> | null>(null);
  const print = usePrintRequest(photoId);

  // The filter chosen (SCRUM-86) and the photo it gives, which is what is
  // sent; "none": the photo as taken. Back to the camera: a new screen, so
  // the filter starts again from "none".
  const [filter, setFilter] = useState<PhotoFilter>("none");
  const [filtered, setFiltered] = useState<{ filter: PhotoFilter; blob: Blob } | null>(null);
  const [filterError, setFilterError] = useState(false);
  const shown = filter !== "none" && filtered?.filter === filter ? filtered.blob : photo;
  // A few tenths of a second: the photo must not leave before its filter.
  const filtering = filter !== "none" && filtered?.filter !== filter;

  useEffect(() => {
    if (filter === "none") return;
    let active = true;
    setFilterError(false);
    filterPhoto(photo, filter).then(
      (blob) => active && setFiltered({ filter, blob }),
      () => {
        if (!active) return;
        // Never a reason to hold the photo: it leaves without a filter.
        setFilter("none");
        setFilterError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [photo, filter]);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(shown);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [shown]);

  useEffect(() => {
    let active = true;
    createClient()
      .rpc("get_print_availability", { p_event_id: eventId })
      .then(({ data }) => {
        if (active) setUnavailable(unavailableMessages[data] ?? null);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  function ensureSent(): Promise<boolean> {
    if (sent.current) return Promise.resolve(true);
    sending.current ??= (async () => {
      setError(null);
      setProgress(0);
      const result = await sendPhoto({
        supabase: createClient(),
        // The photo as shown: filtered once the filter is ready.
        photo: shown,
        photoId,
        eventId,
        guestId,
        published: galleryEnabled && published,
        frame: { line1: tidy(line1), line2: tidy(line2) },
        // Only a choice of the guest; otherwise the server takes the default.
        ambiance: chosenAmbiance,
        onProgress: setProgress,
        onRetry: () => setRetrying(true),
      });
      setProgress(null);
      setRetrying(false);
      sending.current = null;

      if (result === "sent") sent.current = true;
      else setError(result === "event_closed" ? closed : failure);
      return result === "sent";
    })();
    return sending.current;
  }

  // One action at a time: a double tap must not start a second one, nor
  // bounce the screen back while the first is still running.
  const acting = useRef(false);

  async function validate() {
    if (acting.current) return;
    acting.current = true;
    setStage("sending");
    setStage((await ensureSent()) ? "done" : "review");
    acting.current = false;
  }

  async function printPhoto() {
    if (acting.current) return;
    acting.current = true;
    const fromDone = stage === "done";
    setStage("sending");
    const outcome = await print.press(ensureSent, { line1: tidy(line1), line2: tidy(line2) });
    if (outcome === "created") {
      setPrinted(true);
      setStage("done");
    } else {
      // The upload failed (error is set) or the server said no (outcome
      // message): back where the guest was, the photo is not lost.
      setStage(fromDone && sent.current ? "done" : "review");
    }
    acting.current = false;
  }

  const inGallery = galleryEnabled && published;
  const refusal =
    print.outcome && print.outcome !== "created"
      ? printRequestMessages[print.outcome]
      : null;

  if (stage === "sending") {
    return (
      <Screen stepKey="sending">
        <SendingView progress={progress} retrying={retrying} />
      </Screen>
    );
  }

  if (stage === "done") {
    return (
      <Screen
        stepKey={printed ? "printed" : "saved"}
        footer={
          printed ? (
            // Germain, 2026-12-18: after « Imprimer », the guest waits for the
            // print; one action left at the bottom, the queue is a link above.
            <Button variant="secondary" onClick={onDone}>
              Retour à l&apos;accueil
            </Button>
          ) : (
            <>
              <Button icon={<CameraIcon size={20} />} onClick={onAnother ?? onDone}>
                Prendre une autre photo
              </Button>
              <Button variant="secondary" onClick={onDone}>
                Retour à l&apos;accueil
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col items-center gap-3 pt-2 text-center">
          <SuccessMark />
          <h1 className="text-2xl font-semibold">
            {printed ? "C'est parti pour l'impression !" : "Photo enregistrée"}
          </h1>
          <p role="status" className="text-muted">
            {printed
              ? printRequestMessages.created
              : `${
                  !inGallery
                    ? "Votre photo est bien envoyée."
                    : galleryVisible
                      ? "Votre photo est bien envoyée et ajoutée à la galerie."
                      : "Votre photo est bien envoyée. Elle apparaîtra dans la galerie dès son ouverture."
                } Vous pourrez l'imprimer plus tard depuis vos photos.`}
          </p>
        </div>


        {printed ? (
          <div className="flex flex-col gap-3">
            {/* Always visible on the print screens (UX rule 1), even before
                the request shows up in the tracking below. */}
            <PrinterStatus eventId={eventId} />
            <MyPrints eventId={eventId} photoId={photoId} showPrinterStatus={false} />
            {onOpenPrints && (
              <button
                type="button"
                onClick={onOpenPrints}
                className="inline-flex min-h-11 items-center gap-1.5 self-center px-3 text-sm font-semibold text-accent underline underline-offset-4"
              >
                <PrinterIcon size={18} />
                Voir la file d&apos;attente
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {refusal && <ErrorMessage>{refusal}</ErrorMessage>}
            <Button
              variant="secondary"
              icon={<PrinterIcon size={20} />}
              onClick={printPhoto}
              disabled={print.finished || unavailable !== null}
            >
              Imprimer
            </Button>
            {unavailable && <p className="text-sm text-muted">{unavailable}</p>}
          </div>
        )}

        {url && <Polaroid src={url} frame={frame} backgroundSrc={look.backgroundSrc} small />}

        {galleryHref && !printed && (
          <div className="flex justify-center">
            <Link
              href={galleryHref}
              className="inline-flex min-h-11 items-center gap-2 font-semibold text-accent underline"
            >
              <GalleryIcon size={20} />
              Voir la galerie
            </Link>
          </div>
        )}
      </Screen>
    );
  }

  // The print takes all the room (SCRUM-66, 75, 78): no bar under it, the
  // actions float on the same grey table, within thumb reach. Everything the
  // guest needs to decide stays on screen (UX rule 1, SCRUM-52): the printer's
  // badge in the header, its messages just above the actions. Writing the
  // texts opens a panel from the bottom, the print stays in sight.
  return (
    <Screen
      stepKey="review"
      fit
      back={{
        label: "Reprendre la photo",
        icon: <CameraIcon size={22} />,
        onClick: onAnother ?? onDone,
      }}
      aside={<PrinterStatus eventId={eventId} inHeader />}
      footer={
        editing ? (
          <FrameTextEditor
            line1={line1}
            line2={line2}
            placeholder={frameTitle}
            titleLocked={frameTitleLocked}
            ambiances={ambiances}
            ambiance={ambiance}
            custom={custom}
            onAmbiance={setAmbiance}
            onLine1={setLine1}
            onLine2={setLine2}
            onDone={() => setEditing(false)}
          />
        ) : undefined
      }
    >
      {url && (
        // The print on a grey table, so its white borders read as paper; the
        // table runs to the bottom of the screen and carries the actions.
        <div
          data-testid="print-table"
          className={`-mx-4 -mt-2 flex min-h-0 flex-1 flex-col gap-2 bg-divider/60 px-2 pt-2 ${
            editing ? "-mb-4 pb-2" : "-mb-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          }`}
        >
          <div className="flex min-h-0 flex-1">
            <PrintPreview
              src={url}
              fit
              frame={frame}
              backgroundSrc={look.backgroundSrc}
              onOpen={() => setZoomed(true)}
              onEditText={editing ? undefined : () => setEditing(true)}
              editLabel={ambiances.length > 1 ? "Personnaliser le tirage" : undefined}
              subtitleHint="Ajoutez votre texte"
            />
          </div>

          {!editing && (
            <>
              {photoFilters && (
                <PhotoFilters photo={photo} value={filter} onChange={setFilter} />
              )}
              {filterError && (
                <p role="status" className="text-center text-sm text-muted">
                  Le filtre n&apos;a pas pu être appliqué : la photo partira sans filtre.
                </p>
              )}
              {(unavailable || refusal) && (
                <p role="status" className="rounded-xl bg-brand-soft px-3 py-2 text-sm text-on-brand">
                  {refusal ?? unavailable}
                </p>
              )}
              {error && <ErrorMessage>{error}</ErrorMessage>}

              <div data-testid="review-actions" className="flex shrink-0 items-center justify-between gap-1.5 px-0.5 min-[360px]:gap-2 min-[360px]:px-1">
                {galleryEnabled ? (
                  <div className="relative">
                    {/* What sharing means, said once when it is turned on. */}
                    {galleryHint && published && (
                      <p
                        role="status"
                        data-testid="gallery-hint"
                        className="absolute bottom-full left-0 mb-3 w-64 max-w-[calc(100vw-2rem)] animate-pop-in rounded-xl bg-foreground px-3 py-2 text-sm text-surface shadow-lift"
                      >
                        {galleryVisible
                          ? "Les autres invités pourront la voir et l'enregistrer."
                          : "Elle sera visible, et enregistrable, à l'ouverture de la galerie."}
                      </p>
                    )}
                    <GalleryToggle
                      checked={published}
                      onChange={(checked) => {
                        setPublished(checked);
                        setGalleryHint(checked);
                      }}
                    />
                  </div>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-1.5 min-[360px]:gap-3">
                  {/* For a photo the guest does not want printed right away
                      (Germain, 2026-12-09): sent and kept, printable later. */}
                  <button
                    type="button"
                    onClick={validate}
                    disabled={filtering}
                    aria-label="Garder pour plus tard"
                    className="flex min-w-12 flex-col items-center gap-0.5 transition-transform active:scale-95 disabled:opacity-50"
                  >
                    <span className="flex size-12 items-center justify-center rounded-full bg-surface text-foreground shadow-card">
                      <BookmarkIcon size={22} />
                    </span>
                    <span className="whitespace-nowrap text-xs font-semibold">Plus tard</span>
                  </button>
                  <button
                    type="button"
                    onClick={printPhoto}
                    disabled={print.finished || unavailable !== null || filtering}
                    className="inline-flex h-14 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3.5 min-[360px]:gap-2 min-[360px]:px-5 font-semibold text-on-accent shadow-lift transition-transform active:scale-95 active:bg-accent-pressed disabled:bg-divider disabled:text-muted disabled:shadow-none"
                  >
                    <PrinterIcon size={20} />
                    Imprimer
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {url && zoomed && <PrintZoom src={url} frame={frame} backgroundSrc={look.backgroundSrc} onClose={closeZoom} />}
    </Screen>
  );
}

/**
 * Share in the gallery, compact for the row under the print (SCRUM-78): a
 * checkbox drawn as a switch, named in full for screen readers.
 */
function GalleryToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-1.5 font-semibold">
      <GalleryIcon size={18} className="hidden shrink-0 text-muted min-[360px]:block" />
      <span className="whitespace-nowrap text-sm">Galerie</span>
      <span className="relative ml-0.5 inline-flex shrink-0">
        <input
          type="checkbox"
          aria-label="Ajouter à la galerie"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="peer absolute inset-0 size-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="h-7 w-11 rounded-full border border-border bg-divider transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1 top-1 size-5 rounded-full bg-surface shadow-card transition-transform duration-200 peer-checked:translate-x-4"
        />
      </span>
    </label>
  );
}

/** The print as it will come out (SCRUM-65), small or filling the room left. */
function Polaroid({
  src,
  frame,
  small = false,
  fit = false,
  backgroundSrc,
}: {
  src: string;
  frame: FrameText;
  backgroundSrc?: string | null;
  small?: boolean;
  fit?: boolean;
}) {
  return (
    <PrintPreview
      src={src}
      frame={frame}
      fit={fit}
      backgroundSrc={backgroundSrc}
      maxWidth={small ? "11rem" : "24rem"}
    />
  );
}

function SendingView({
  progress,
  retrying,
}: {
  progress: number | null;
  retrying: boolean;
}) {
  const uploading = progress !== null;
  const circumference = 2 * Math.PI * 44;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-12 text-center">
      <div className="relative size-32">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="50" cy="50" r="44" className="fill-none stroke-divider" strokeWidth="8" />
          <circle
            cx="50"
            cy="50"
            r="44"
            className={`fill-none stroke-accent transition-[stroke-dashoffset] duration-300 ${
              uploading ? "" : "animate-soft-pulse"
            }`}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - (progress ?? 1))}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-accent">
          <PrinterIcon size={36} />
        </span>
      </div>
      <p role="status" className="text-lg font-semibold">
        {retrying
          ? "La connexion est lente, nous réessayons. Ne fermez pas la page."
          : uploading
            ? "Envoi de votre photo…"
            : "Envoi de votre demande…"}
      </p>
      {uploading && (
        <progress
          aria-label="Progression de l'envoi"
          value={progress ?? 0}
          max={1}
          className="sr-only"
        />
      )}
      <p className="text-muted">Quelques secondes, nous nous occupons de tout.</p>
    </div>
  );
}

/** A check that draws itself: the flow is over, and it went well. */
function SuccessMark() {
  return (
    <span className="flex size-20 animate-pop-in items-center justify-center rounded-full bg-success text-surface shadow-lift">
      <svg viewBox="0 0 24 24" className="size-10" aria-hidden="true">
        <path
          d="M20 6 9 17l-5-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="24"
          strokeDashoffset="24"
          className="animate-draw-check"
        />
      </svg>
    </span>
  );
}

const MAX_LINE = 30;

/**
 * The two lines of the band (SCRUM-61), in the bar while the print above
 * follows each key. 30 characters a line, emojis left out as they type.
 */
function FrameTextEditor({
  line1,
  line2,
  placeholder,
  titleLocked,
  ambiances,
  ambiance,
  custom,
  onAmbiance,
  onLine1,
  onLine2,
  onDone,
}: {
  line1: string;
  line2: string;
  placeholder: string;
  titleLocked: boolean;
  ambiances: AmbianceId[];
  ambiance: AmbianceId | null;
  custom: { textColor: FrameTextColor; imageUrl: string | null };
  onAmbiance: (id: AmbianceId) => void;
  onLine1: (value: string) => void;
  onLine2: (value: string) => void;
  onDone: () => void;
}) {
  // « Texte » and « Ambiance » (SCRUM-89); the text alone with one ambiance.
  const [tab, setTab] = useState<"text" | "ambiance">("text");
  const tabs = ambiances.length > 1;
  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    hint: string
  ) => (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <span className="flex items-center gap-2 rounded-xl border-[1.5px] border-accent bg-surface px-3">
        <input
          value={value}
          onChange={(event) => onChange(stripUnprintable(event.target.value))}
          maxLength={MAX_LINE}
          placeholder={hint}
          enterKeyHint="done"
          onKeyDown={(event) => {
            if (event.key === "Enter") onDone();
          }}
          // 16 px: iOS zooms on smaller fields.
          className="min-h-11 min-w-0 flex-1 bg-transparent text-base font-normal outline-none"
        />
        <span className="text-xs font-normal text-muted">
          {Array.from(value).length}/{MAX_LINE}
        </span>
      </span>
    </label>
  );

  const text = (
    <div
      role={tabs ? "tabpanel" : undefined}
      id={tabs ? "frame-tab-panel" : undefined}
      aria-labelledby={tabs ? "frame-tab-text" : undefined}
      className="flex flex-col gap-3"
    >
      <p className="text-sm text-muted">
        Il vous aidera aussi à reconnaître votre tirage à l&apos;imprimante.
      </p>
      {titleLocked ? (
        // The organiser's title, shown but not editable (Germain, 2026-12-11).
        <div className="flex flex-col gap-1 text-sm font-semibold" data-testid="frame-title-locked">
          Titre
          <span className="flex min-h-11 items-center gap-2 rounded-xl border-[1.5px] border-border bg-divider/60 px-3 text-base font-normal text-muted">
            <LockIcon size={18} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{line1}</span>
          </span>
          <span className="text-xs font-normal text-muted">Choisi par l&apos;organisateur</span>
        </div>
      ) : (
        field("Votre petit mot", line1, onLine1, placeholder)
      )}
      {field("Deuxième ligne (facultative)", line2, onLine2, "Par exemple une date")}
    </div>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="frame-text-editor">
      {tabs && (
        <div
          role="tablist"
          aria-label="Personnaliser le tirage"
          className="grid grid-cols-2 gap-1 rounded-full bg-divider/70 p-1"
        >
          {(
            [
              ["text", "Texte"],
              ["ambiance", "Ambiance"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`frame-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="frame-tab-panel"
              onClick={() => setTab(id)}
              className={`min-h-11 rounded-full text-sm font-semibold transition-colors ${
                tab === id ? "bg-surface text-foreground shadow-sm" : "text-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tabs && tab === "ambiance" ? (
        <div
          role="tabpanel"
          id="frame-tab-panel"
          aria-labelledby="frame-tab-ambiance"
          data-testid="ambiance-row"
          // Sideways on a narrow screen, never the page.
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        >
          {ambiances.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === ambiance}
              data-testid={`ambiance-${id}`}
              onClick={() => onAmbiance(id)}
              className={`flex w-[60px] shrink-0 flex-col items-center gap-1 rounded-xl border-2 p-1 text-xs font-semibold ${
                id === ambiance ? "border-accent text-foreground" : "border-transparent text-muted"
              }`}
            >
              <AmbianceSwatch id={id} custom={custom} />
              <span className="w-full truncate text-center">{AMBIANCES[id].label}</span>
            </button>
          ))}
        </div>
      ) : (
        text
      )}
      <Button variant="secondary" onClick={onDone}>
        C&apos;est bon
      </Button>
    </div>
  );
}
