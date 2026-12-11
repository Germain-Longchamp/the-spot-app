"use client";

import { FormEvent, useState } from "react";
import { DENIED, FAILED } from "@/components/admin/create-event-form";
import {
  AmbiancePicker,
  type AmbianceImageOutcome,
  type CustomImage,
  type FrameAmbianceOutcome,
  type OfferedAmbiancesOutcome,
} from "@/components/admin/ambiance-picker";
import { FrameTitleLockToggle, type FrameTitleLockOutcome } from "@/components/admin/frame-title-lock-toggle";
import { PhotoFiltersToggle, type PhotoFiltersOutcome } from "@/components/admin/photo-filters-toggle";
import { PrintPreview } from "@/components/guest/print-preview";
import { Button } from "@/components/ui/button";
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

/**
 * The text printed under every photo of the event (SCRUM-62), with the print
 * as it will come out. Empty: the event's name.
 */
export function FrameTitleForm({
  event,
  onSave,
  onSaveAmbiance,
  onSaveOffered,
  onSaveImage,
  onSavePhotoFilters,
  onSaveTitleLock,
}: {
  event: AdminEvent;
  onSave: (title: string) => Promise<FrameTitleOutcome>;
  onSaveAmbiance: (id: AmbianceId) => Promise<FrameAmbianceOutcome>;
  onSaveOffered: (ids: AmbianceId[]) => Promise<OfferedAmbiancesOutcome>;
  onSaveImage: (form: FormData) => Promise<AmbianceImageOutcome>;
  onSavePhotoFilters: (enabled: boolean) => Promise<PhotoFiltersOutcome>;
  onSaveTitleLock: (locked: boolean) => Promise<FrameTitleLockOutcome>;
}) {
  const [title, setTitle] = useState(event.frameTitle ?? "");
  const [ambiance, setAmbiance] = useState<AmbianceId | null>(event.frameAmbiance);
  const [offered, setOffered] = useState<AmbianceId[]>(event.offeredAmbiances);
  const [custom, setCustom] = useState<CustomImage>({
    textColor: event.frameStyle.textColor,
    url: event.frameBackgroundUrl ?? null,
    sent: event.frameStyle.backgroundPath !== null,
  });
  // The print as it will come out: the default ambiance; none (an event made
  // before SCRUM-90 and never set): its own style.
  const look = ambiance
    ? ambianceLook(ambiance, { textColor: custom.textColor, imageUrl: custom.url })
    : {
        background: event.frameStyle.background,
        textColor: event.frameStyle.textColor,
        font: event.frameFont,
        backgroundSrc: event.frameStyle.background === "image" ? custom.url : null,
      };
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
            font: look.font,
            background: look.background,
            textColor: look.textColor,
          }}
          backgroundSrc={look.backgroundSrc}
        />
      </div>
    </form>
  );
}
