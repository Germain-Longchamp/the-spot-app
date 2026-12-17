"use client";

import { FormEvent, useEffect, useState } from "react";
import { FAILED } from "@/components/admin/create-event-form";
import {
  AmbiancePicker,
  type AmbianceImageOutcome,
  type CustomImage,
  type FrameAmbianceOutcome,
  type OfferedAmbiancesOutcome,
} from "@/components/admin/ambiance-picker";
import { FrameTitleLockToggle, type FrameTitleLockOutcome } from "@/components/admin/frame-title-lock-toggle";
import { PhotoFiltersToggle, type PhotoFiltersOutcome } from "@/components/admin/photo-filters-toggle";
import { PhotoImportToggle, type PhotoImportOutcome } from "@/components/admin/photo-import-toggle";
import {
  SettingError,
  SettingsSection,
  SettingsTab,
  useSettingFeedback,
} from "@/components/admin/settings-section";
import { PrintPreview } from "@/components/guest/print-preview";
import { Button } from "@/components/ui/button";
import { LockIcon } from "@/components/ui/icons";
import { PHOTO_FILTER_IDS } from "@/lib/guest/photo-filters";
import type { AdminEvent, FrameTitleResult } from "@/lib/admin/events";
import { MAX_FRAME_TITLE_LENGTH } from "@/lib/admin/events-input";
import { ambianceLook, type AmbianceId } from "@/lib/print/ambiances";

export type FrameTitleOutcome = FrameTitleResult | { kind: "denied" };

/** A stand-in photo for the frame preview: two guests, as in Alison's mockup. */
const SAMPLE_PHOTO =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#E9CFC0"/><rect y="360" width="400" height="140" fill="#D9B3A2"/><circle cx="150" cy="200" r="48" fill="#B06B6E"/><rect x="92" y="256" width="116" height="244" rx="56" fill="#B06B6E"/><circle cx="262" cy="212" r="45" fill="#8E4A55"/><rect x="206" y="266" width="112" height="234" rx="54" fill="#8E4A55"/></svg>`,
  );

const UNSAVED = "Le titre du tirage n'est pas enregistré. Quitter quand même ?";

/** What the guests get, in a few words, under the preview (SCRUM-91). */
export function guestSummary(input: {
  titleLocked: boolean;
  ambiances: number;
  filters: boolean;
  photoImport?: boolean;
}): string {
  const choice =
    input.ambiances > 1
      ? `Les invités choisissent parmi ${input.ambiances} ambiances`
      : "Une seule ambiance";
  const filters = input.filters
    ? `${input.ambiances > 1 ? " et" : ","} ${PHOTO_FILTER_IDS.length} filtres`
    : ", sans filtre";
  const imports = input.photoImport ? " Import de photos possible." : "";
  return `${input.titleLocked ? "Titre figé" : "Titre modifiable par les invités"} · ${choice}${filters}.${imports}`;
}

/**
 * The title printed under every photo (SCRUM-62), saved by its button: it is
 * checked, and a half-typed title must not reach the prints. Changed and not
 * saved: leaving the tab asks first (SCRUM-91).
 */
function FrameTitleField({
  event,
  title,
  onTitle,
  onSave,
}: {
  event: AdminEvent;
  title: string;
  onTitle: (title: string) => void;
  onSave: (title: string) => Promise<FrameTitleOutcome>;
}) {
  const feedback = useSettingFeedback();
  const [saved, setSaved] = useState(event.frameTitle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const length = Array.from(title.trim()).length;
  const dirty = title.trim() !== saved.trim();

  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // Another tab, the list…: links of the app, before Next follows them.
    const click = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!link || e.defaultPrevented || e.button !== 0) return;
      if (!window.confirm(UNSAVED)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await onSave(title);
      if (outcome.kind === "applied") {
        onTitle(outcome.frameTitle ?? "");
        setSaved(outcome.frameTitle ?? "");
        feedback.saved();
      } else if (outcome.kind === "invalid") {
        setError(outcome.message);
      } else if (outcome.kind === "denied") {
        feedback.denied();
      } else {
        setError(FAILED);
      }
    } catch {
      setError(FAILED);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} noValidate aria-label="Texte du cadre" className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 font-semibold">
        Titre
        <span className="flex items-center gap-2 rounded-2xl border border-border bg-background px-4">
          <input
            aria-describedby={`frame-title-hint-${event.id}`}
            value={title}
            onChange={(e) => {
              onTitle(e.target.value);
              setError(null);
            }}
            maxLength={MAX_FRAME_TITLE_LENGTH}
            placeholder={event.name}
            className="min-h-[52px] min-w-0 flex-1 bg-transparent font-normal outline-none"
          />
          <span data-testid="frame-title-count" className="text-sm font-normal text-muted">
            {length}/{MAX_FRAME_TITLE_LENGTH}
          </span>
        </span>
      </label>
      <p id={`frame-title-hint-${event.id}`} className="-mt-1 text-sm text-muted">
        La première ligne sous chaque photo. Vide : le nom de l&apos;événement.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" loading={busy} disabled={!dirty} className="self-start">
          Enregistrer le texte
        </Button>
        {dirty && !busy && (
          <span data-testid="frame-title-unsaved" className="text-sm text-muted">
            Pas encore enregistré
          </span>
        )}
      </div>
      <SettingError text={error} />
    </form>
  );
}

/**
 * The « Tirage » tab (SCRUM-91): three sections (the text, the ambiances, the
 * photo) and the print as it will come out, always in sight: a column that
 * stays on a computer, small at the top on a phone.
 */
export function FrameTitleForm({
  event,
  onSave,
  onSaveAmbiance,
  onSaveOffered,
  onSaveImage,
  onSavePhotoFilters,
  onSavePhotoImport,
  onSaveTitleLock,
}: {
  event: AdminEvent;
  onSave: (title: string) => Promise<FrameTitleOutcome>;
  onSaveAmbiance: (id: AmbianceId) => Promise<FrameAmbianceOutcome>;
  onSaveOffered: (ids: AmbianceId[]) => Promise<OfferedAmbiancesOutcome>;
  onSaveImage: (form: FormData) => Promise<AmbianceImageOutcome>;
  onSavePhotoFilters: (enabled: boolean) => Promise<PhotoFiltersOutcome>;
  onSavePhotoImport: (enabled: boolean) => Promise<PhotoImportOutcome>;
  onSaveTitleLock: (locked: boolean) => Promise<FrameTitleLockOutcome>;
}) {
  const [title, setTitle] = useState(event.frameTitle ?? "");
  const [titleLocked, setTitleLocked] = useState(event.frameTitleLocked);
  const [filters, setFilters] = useState(event.photoFilters);
  const [photoImport, setPhotoImport] = useState(event.photoImport);
  const [ambiance, setAmbiance] = useState<AmbianceId | null>(event.frameAmbiance);
  const [offered, setOffered] = useState<AmbianceId[]>(event.offeredAmbiances);
  // An offered ambiance pointed at: shown, not chosen (SCRUM-91).
  const [peek, setPeek] = useState<AmbianceId | null>(null);
  const [custom, setCustom] = useState<CustomImage>({
    textColor: event.frameStyle.textColor,
    url: event.frameBackgroundUrl ?? null,
    sent: event.frameStyle.backgroundPath !== null,
  });
  const shown = peek ?? ambiance;
  // The print as it will come out: the default ambiance; none (an event made
  // before SCRUM-90 and never set): its own style.
  const look = shown
    ? ambianceLook(shown, { textColor: custom.textColor, imageUrl: custom.url })
    : {
        background: event.frameStyle.background,
        textColor: event.frameStyle.textColor,
        font: event.frameFont,
        backgroundSrc: event.frameStyle.background === "image" ? custom.url : null,
      };
  const choices = ambiance
    ? 1 + offered.filter((id) => id !== ambiance && (id !== "personnalisee" || custom.sent)).length
    : 1;

  return (
    <SettingsTab className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row-reverse lg:items-start">
        <aside
          data-testid="frame-title-preview"
          aria-label="Aperçu du tirage"
          className="flex shrink-0 items-center gap-3 rounded-xl bg-divider/60 p-3 lg:sticky lg:top-4 lg:w-64 lg:flex-col"
        >
          <div className="relative w-24 shrink-0 lg:w-full">
            <PrintPreview
              src={SAMPLE_PHOTO}
              maxWidth="13rem"
              frame={{
                line1: title.trim() || event.name,
                line2: null,
                font: look.font,
                background: look.background,
                textColor: look.textColor,
              }}
              backgroundSrc={look.backgroundSrc}
            />
            {titleLocked && (
              <span
                data-testid="preview-title-locked"
                title="Titre figé"
                className="absolute bottom-1 left-1 flex size-6 items-center justify-center rounded-full bg-surface text-foreground shadow-card"
              >
                <LockIcon size={14} />
              </span>
            )}
          </div>
          <p data-testid="preview-summary" className="text-sm text-muted lg:text-center">
            {peek && peek !== ambiance ? "Aperçu de l'ambiance proposée. " : ""}
            {guestSummary({ titleLocked, ambiances: choices, filters, photoImport })}
          </p>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <SettingsSection title="Texte du tirage" hint="Ce qui est écrit sous chaque photo." testId="section-text">
            <FrameTitleField event={event} title={title} onTitle={setTitle} onSave={onSave} />
            <FrameTitleLockToggle locked={event.frameTitleLocked} onSave={onSaveTitleLock} onApplied={setTitleLocked} />
          </SettingsSection>

          <SettingsSection
            title="Ambiances"
            hint="Le fond, la couleur du texte et la police des tirages."
            testId="section-ambiances"
          >
            <AmbiancePicker
              ambiance={ambiance}
              offered={offered}
              custom={custom}
              onChange={(next) => {
                if (next.ambiance !== undefined) setAmbiance(next.ambiance);
                if (next.offered) setOffered(next.offered);
                if (next.custom) setCustom(next.custom);
              }}
              onSaveAmbiance={onSaveAmbiance}
              onSaveOffered={onSaveOffered}
              onSaveImage={onSaveImage}
              onPreview={setPeek}
            />
          </SettingsSection>

          <SettingsSection
            title="Photo"
            hint="Ce que l'invité peut faire à sa photo avant de l'imprimer."
            testId="section-photo"
          >
            <PhotoFiltersToggle initial={event.photoFilters} onSave={onSavePhotoFilters} onApplied={setFilters} />
            <PhotoImportToggle initial={event.photoImport} onSave={onSavePhotoImport} onApplied={setPhotoImport} />
          </SettingsSection>
        </div>
      </div>
    </SettingsTab>
  );
}
