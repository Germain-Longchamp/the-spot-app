"use client";

import { useRef, useState } from "react";
import type { FrameAmbianceResult, OfferedAmbiancesResult } from "@/lib/admin/events";
import type { AmbianceImageResult } from "@/lib/admin/frame-style";
import { prepareBackground } from "@/lib/admin/frame-background";
import { SettingError, useSettingFeedback } from "@/components/admin/settings-section";
import { AmbianceSwatch } from "@/components/ui/ambiance-swatch";
import { AMBIANCE_IDS, AMBIANCES, type AmbianceId } from "@/lib/print/ambiances";
import type { FrameTextColor } from "@/lib/print/layout";

export type FrameAmbianceOutcome = FrameAmbianceResult | { kind: "denied" };
export type OfferedAmbiancesOutcome = OfferedAmbiancesResult | { kind: "denied" };
export type AmbianceImageOutcome = AmbianceImageResult | { kind: "denied" };

/** The admin's own image, « Personnalisée »: its colour and a link to show it. */
export interface CustomImage {
  textColor: FrameTextColor;
  url: string | null;
  /** An image was sent (the link may have expired). */
  sent: boolean;
}

const FAILED = "Le réglage n'a pas été enregistré. Vérifiez le réseau, puis réessayez.";

const tile = (on: boolean, disabled = false) =>
  `flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-1.5 text-xs font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
    on ? "border-accent bg-accent-soft" : "border-border bg-background"
  } ${disabled ? "cursor-not-allowed opacity-50" : ""}`;

/**
 * The ambiances of the event's prints (SCRUM-90): the default one, the tirage
 * of a guest who chooses nothing, and those offered to the guests. Saved as
 * soon as changed. « Personnalisée » is the admin's own image, its text
 * colour chosen by the server for contrast.
 */
export function AmbiancePicker({
  ambiance,
  offered,
  custom,
  onChange,
  onSaveAmbiance,
  onSaveOffered,
  onSaveImage,
  onPreview,
}: {
  ambiance: AmbianceId | null;
  offered: AmbianceId[];
  custom: CustomImage;
  onChange: (next: { ambiance?: AmbianceId | null; offered?: AmbianceId[]; custom?: CustomImage }) => void;
  onSaveAmbiance: (id: AmbianceId) => Promise<FrameAmbianceOutcome>;
  onSaveOffered: (ids: AmbianceId[]) => Promise<OfferedAmbiancesOutcome>;
  onSaveImage: (form: FormData) => Promise<AmbianceImageOutcome>;
  /** An offered ambiance pointed at or touched, shown on the preview without choosing it; null: back. */
  onPreview?: (id: AmbianceId | null) => void;
}) {
  const feedback = useSettingFeedback();
  const input = useRef<HTMLInputElement>(null);
  const makeDefault = useRef(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [defaultError, setDefaultError] = useState<string | null>(null);
  const [offeredError, setOfferedError] = useState<string | null>(null);
  // An image that could not be sent, kept for « Réessayer ».
  const [pending, setPending] = useState<{ file: Blob; makeDefault: boolean } | null>(null);

  /** Saved: « Enregistré » by the section's title; expired: the tab's message; else a red line. */
  async function run<T extends { kind: string }>(
    action: () => Promise<T>,
    sayError: (text: string | null) => void,
    undo: () => void
  ): Promise<T | null> {
    setBusy(true);
    sayError(null);
    let outcome: T | { kind: "error" };
    try {
      outcome = await action();
    } catch {
      outcome = { kind: "error" };
    }
    setBusy(false);
    if (outcome.kind === "applied") {
      feedback.saved();
      return outcome as T;
    }
    undo();
    if (outcome.kind === "denied") feedback.denied();
    else sayError(outcome.kind === "invalid" && "message" in outcome ? String(outcome.message) : FAILED);
    return null;
  }

  async function pickDefault(id: AmbianceId) {
    if (busy || id === ambiance) return;
    if (id === "personnalisee" && !custom.sent) {
      makeDefault.current = true;
      input.current?.click();
      return;
    }
    const previous = ambiance;
    onChange({ ambiance: id });
    const outcome = await run(
      () => onSaveAmbiance(id),
      setDefaultError,
      () => onChange({ ambiance: previous })
    );
    if (outcome?.kind === "applied") onChange({ ambiance: outcome.frameAmbiance });
  }

  async function saveOffered(ids: AmbianceId[]) {
    if (busy) return;
    const previous = offered;
    onChange({ offered: ids });
    const outcome = await run(
      () => onSaveOffered(ids),
      setOfferedError,
      () => onChange({ offered: previous })
    );
    if (outcome?.kind === "applied") onChange({ offered: outcome.offeredAmbiances });
  }

  async function sendImage(file: Blob, asDefault: boolean) {
    const form = new FormData();
    form.set("image", file, "fond.jpg");
    if (asDefault) form.set("makeDefault", "true");
    setUploading(true);
    const outcome = await run(
      () => onSaveImage(form),
      setDefaultError,
      () => undefined
    );
    setUploading(false);
    if (outcome?.kind === "applied") {
      setPending(null);
      onChange({
        custom: { textColor: outcome.textColor, url: outcome.backgroundUrl, sent: true },
        ...(outcome.frameAmbiance ? { ambiance: outcome.frameAmbiance } : {}),
      });
    } else if (!outcome) {
      setPending({ file, makeDefault: asDefault });
    }
  }

  async function chosen(file: File | undefined) {
    const asDefault = makeDefault.current;
    makeDefault.current = false;
    if (input.current) input.current.value = "";
    if (!file) return;
    const prepared = await prepareBackground(file);
    if (prepared.kind === "invalid") {
      setDefaultError(prepared.message);
      return;
    }
    await sendImage(prepared.file, asDefault);
  }

  const offeredSet = new Set(offered);
  const others = AMBIANCE_IDS.filter((id) => id !== ambiance && (id !== "personnalisee" || custom.sent));

  return (
    <div className="flex flex-col gap-5" aria-busy={busy}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Ambiance par défaut</legend>
        <p className="-mt-1 text-sm text-muted">Le tirage de l&apos;invité qui ne choisit rien. Fond, couleur et police assortis.</p>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5" data-testid="ambiance-default">
          {AMBIANCE_IDS.map((id) => {
            const checked = id === ambiance;
            const needsImage = id === "personnalisee" && !custom.sent;
            return (
              <label key={id} data-testid={`ambiance-default-${id}`} className={tile(checked)}>
                <input
                  type="radio"
                  name="frame-ambiance"
                  value={id}
                  checked={checked}
                  disabled={busy}
                  onChange={() => pickDefault(id)}
                  className="sr-only"
                />
                {needsImage ? (
                  <span
                    aria-hidden
                    className="flex aspect-[2/3] w-full items-center justify-center rounded-md border border-dashed border-border text-2xl text-muted"
                  >
                    +
                  </span>
                ) : (
                  <AmbianceSwatch id={id} custom={{ textColor: custom.textColor, imageUrl: custom.url }} />
                )}
                {needsImage ? "Votre image" : AMBIANCES[id].label}
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {custom.sent && (
            <label
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                busy ? "pointer-events-none opacity-60" : ""
              }`}
            >
              Remplacer votre image
              <input
                type="file"
                accept="image/jpeg,image/png"
                disabled={busy}
                data-testid="ambiance-image-replace"
                onChange={(e) => {
                  makeDefault.current = false;
                  chosen(e.target.files?.[0]);
                }}
                className="sr-only"
              />
            </label>
          )}
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png"
            disabled={busy}
            data-testid="ambiance-image-file"
            onChange={(e) => chosen(e.target.files?.[0])}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
          />
          {pending && (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendImage(pending.file, pending.makeDefault)}
              className="min-h-11 rounded-full px-4 text-sm font-semibold text-accent"
            >
              Réessayer
            </button>
          )}
        </div>
        <p className="text-sm text-muted">
          Votre image : 1200 × 1800 px (10 × 15 cm), JPG ou PNG, 10 Mo au plus. Le centre est caché par la photo ; la
          couleur du texte est choisie pour rester lisible.
        </p>
        {uploading && (
          <div data-testid="ambiance-image-progress" className="flex flex-col gap-1">
            <span className="text-sm text-muted">Envoi de votre image…</span>
            <span
              role="progressbar"
              aria-label="Envoi de votre image"
              className="h-1.5 overflow-hidden rounded-full bg-divider"
            >
              <span className="block h-full w-1/3 rounded-full bg-accent motion-safe:animate-soft-pulse" />
            </span>
          </div>
        )}
        <SettingError text={defaultError} />
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Ambiances proposées aux invités</legend>
        <p className="-mt-1 text-sm text-muted">
          En plus de l&apos;ambiance par défaut, l&apos;invité peut choisir celles-ci sur « Votre photo ».
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => saveOffered(others)}
            className="min-h-11 rounded-full border border-border px-4 text-sm font-semibold"
          >
            Tout cocher
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => saveOffered([])}
            className="min-h-11 rounded-full border border-border px-4 text-sm font-semibold"
          >
            Aucune
          </button>
        </div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5" data-testid="ambiance-offered">
          {AMBIANCE_IDS.map((id) => {
            const isDefault = id === ambiance;
            const unavailable = id === "personnalisee" && !custom.sent;
            const checked = isDefault || offeredSet.has(id);
            return (
              <label
                key={id}
                data-testid={`ambiance-offered-${id}`}
                className={tile(checked, unavailable)}
                onMouseEnter={() => !unavailable && onPreview?.(id)}
                onMouseLeave={() => onPreview?.(null)}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy || isDefault || unavailable}
                  onFocus={() => !unavailable && onPreview?.(id)}
                  onBlur={() => onPreview?.(null)}
                  onChange={() =>
                    saveOffered(
                      offeredSet.has(id) ? offered.filter((o) => o !== id) : AMBIANCE_IDS.filter((o) => o === id || offeredSet.has(o))
                    )
                  }
                  className="sr-only"
                />
                <AmbianceSwatch id={id} custom={{ textColor: custom.textColor, imageUrl: custom.url }} />
                {AMBIANCES[id].label}
                {isDefault && <span className="font-normal text-muted">par défaut</span>}
              </label>
            );
          })}
        </div>
        <SettingError text={offeredError} />
      </fieldset>
    </div>
  );
}
