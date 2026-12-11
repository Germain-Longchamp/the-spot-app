"use client";

import { FormEvent, useState } from "react";
import { DENIED, FAILED } from "@/components/admin/create-event-form";
import { FrameFontPicker, type FrameFontOutcome } from "@/components/admin/frame-font-picker";
import { FrameStylePicker, type FrameStyleOutcome } from "@/components/admin/frame-style-picker";
import { FrameTitleLockToggle, type FrameTitleLockOutcome } from "@/components/admin/frame-title-lock-toggle";
import { PhotoFiltersToggle, type PhotoFiltersOutcome } from "@/components/admin/photo-filters-toggle";
import { PrintPreview } from "@/components/guest/print-preview";
import { Button } from "@/components/ui/button";
import type { AdminEvent, FrameStyle, FrameTitleResult } from "@/lib/admin/events";
import { MAX_FRAME_TITLE_LENGTH } from "@/lib/admin/events-input";
import type { FrameFont } from "@/lib/print/layout";

export type FrameTitleOutcome = FrameTitleResult | { kind: "denied" };

/** A stand-in photo for the frame preview: two guests, as in Alison's mockup. */
const SAMPLE_PHOTO =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#E9CFC0"/><rect y="360" width="400" height="140" fill="#D9B3A2"/><circle cx="150" cy="200" r="48" fill="#B06B6E"/><rect x="92" y="256" width="116" height="244" rx="56" fill="#B06B6E"/><circle cx="262" cy="212" r="45" fill="#8E4A55"/><rect x="206" y="266" width="112" height="234" rx="54" fill="#8E4A55"/></svg>`,
  );

/**
 * The text printed under every photo of the event (SCRUM-62), with the print
 * as it will come out. Empty: the event's name.
 */
export function FrameTitleForm({
  event,
  onSave,
  onSaveFont,
  onSaveStyle,
  onSavePhotoFilters,
  onSaveTitleLock,
}: {
  event: AdminEvent;
  onSave: (title: string) => Promise<FrameTitleOutcome>;
  onSaveFont: (font: string) => Promise<FrameFontOutcome>;
  onSaveStyle: (form: FormData) => Promise<FrameStyleOutcome>;
  onSavePhotoFilters: (enabled: boolean) => Promise<PhotoFiltersOutcome>;
  onSaveTitleLock: (locked: boolean) => Promise<FrameTitleLockOutcome>;
}) {
  const [title, setTitle] = useState(event.frameTitle ?? "");
  const [font, setFont] = useState<FrameFont>(event.frameFont);
  const [style, setStyle] = useState<FrameStyle>(event.frameStyle);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(event.frameBackgroundUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const length = Array.from(title.trim()).length;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await onSave(title);
      if (outcome.kind === "applied") {
        setTitle(outcome.frameTitle ?? "");
        setMessage({
          error: false,
          text: outcome.frameTitle
            ? "Texte enregistré : il sera sur les prochains tirages."
            : "Texte retiré : les prochains tirages porteront le nom de l'événement.",
        });
      } else if (outcome.kind === "invalid") {
        setMessage({ error: true, text: outcome.message });
      } else {
        setMessage({ error: true, text: outcome.kind === "denied" ? DENIED : FAILED });
      }
    } catch {
      setMessage({ error: true, text: FAILED });
    }
    setBusy(false);
  }

  return (
    <form
      onSubmit={save}
      noValidate
      aria-label="Texte du cadre"
      className="flex flex-col gap-4 rounded-xl border border-border p-3 sm:flex-row"
    >
      <div className="flex flex-1 flex-col gap-2">
        <label className="flex flex-col gap-1 font-semibold">
          Texte du cadre
          <span className="flex items-center gap-2 rounded-2xl border border-border bg-background px-4">
            <input
              aria-describedby={`frame-title-hint-${event.id}`}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setMessage(null);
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
          Imprimé sous chaque photo. Vide : le nom de l&apos;événement.
        </p>
        <Button type="submit" variant="secondary" loading={busy} className="self-start">
          Enregistrer le texte
        </Button>
        {message && (
          <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-danger" : ""}`}>
            {message.text}
          </p>
        )}
        <FrameTitleLockToggle locked={event.frameTitleLocked} onSave={onSaveTitleLock} />
        <FrameFontPicker
          title={title.trim() || event.name}
          value={font}
          onChange={setFont}
          onSave={onSaveFont}
        />
        <FrameStylePicker
          value={style}
          backgroundUrl={backgroundUrl}
          onChange={(next, url) => {
            setStyle(next);
            setBackgroundUrl(url);
          }}
          onSave={onSaveStyle}
        />
        <PhotoFiltersToggle initial={event.photoFilters} onSave={onSavePhotoFilters} />
      </div>
      <div
        data-testid="frame-title-preview"
        className="flex w-full shrink-0 items-start justify-center self-start rounded-xl bg-divider/60 p-3 sm:w-56"
      >
        <PrintPreview
          src={SAMPLE_PHOTO}
          maxWidth="11rem"
          frame={{
            line1: title.trim() || event.name,
            line2: null,
            font,
            background: style.background,
            textColor: style.textColor,
          }}
          backgroundSrc={style.background === "image" ? backgroundUrl : null}
        />
      </div>
    </form>
  );
}
