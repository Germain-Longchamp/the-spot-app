"use client";

import { useRef, useState } from "react";
import type { FrameStyle, FrameStyleResult } from "@/lib/admin/events";
import { prepareBackground } from "@/lib/admin/frame-background";
import { contrastRatio, MIN_CONTRAST } from "@/lib/print/contrast";
import {
  FRAME_BACKGROUND_IDS,
  FRAME_BACKGROUNDS,
  FRAME_TEXT_COLOR_IDS,
  FRAME_TEXT_COLORS,
  type FrameBackground,
  type FrameTextColor,
} from "@/lib/print/layout";

export type FrameStyleOutcome = FrameStyleResult | { kind: "denied" };

const DENIED = "Votre session a expiré. Reconnectez-vous.";
const FAILED = "Le réglage n'a pas été enregistré. Vérifiez le réseau, puis réessayez.";

/** Hard to read on this plain paper? Never blocks (Germain 2026-12-11). */
export function lowContrast(style: Pick<FrameStyle, "background" | "textColor">): boolean {
  if (style.background === "image") return false;
  return contrastRatio(FRAME_BACKGROUNDS[style.background].color, FRAME_TEXT_COLORS[style.textColor].line1) < MIN_CONTRAST;
}

/**
 * The paper and the texts' colour of the next prints (SCRUM-85). Saved as
 * soon as picked, as the font. "Image" asks for a file the first time; the
 * last image is kept, so going back to it needs no new upload.
 */
export function FrameStylePicker({
  value,
  backgroundUrl,
  onChange,
  onSave,
}: {
  value: FrameStyle;
  backgroundUrl: string | null;
  onChange: (style: FrameStyle, backgroundUrl: string | null) => void;
  onSave: (form: FormData) => Promise<FrameStyleOutcome>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  // An image that could not be sent, kept for "Réessayer".
  const [pending, setPending] = useState<Blob | null>(null);

  async function save(next: { background: FrameBackground; textColor: FrameTextColor }, image?: Blob) {
    if (busy) return;
    const previous = { style: value, url: backgroundUrl };
    if (!image) onChange({ ...value, ...next }, backgroundUrl);
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.set("background", next.background);
    form.set("textColor", next.textColor);
    if (image) form.set("image", image, "fond.jpg");
    try {
      const outcome = await onSave(form);
      if (outcome.kind === "applied") {
        setPending(null);
        onChange(outcome.style, outcome.backgroundUrl);
        setMessage({
          error: false,
          text: `Enregistré : fond ${FRAME_BACKGROUNDS[outcome.style.background].label.toLowerCase()}, texte ${FRAME_TEXT_COLORS[
            outcome.style.textColor
          ].label.toLowerCase()}, sur les prochains tirages.`,
        });
      } else {
        onChange(previous.style, previous.url);
        if (image && outcome.kind === "error") setPending(image);
        setMessage({
          error: true,
          text: outcome.kind === "invalid" ? outcome.message : outcome.kind === "denied" ? DENIED : FAILED,
        });
      }
    } catch {
      onChange(previous.style, previous.url);
      if (image) setPending(image);
      setMessage({ error: true, text: FAILED });
    }
    setBusy(false);
  }

  async function chosen(file: File | undefined) {
    if (!file) return;
    const prepared = await prepareBackground(file);
    if (input.current) input.current.value = "";
    if (prepared.kind === "invalid") {
      setMessage({ error: true, text: prepared.message });
      return;
    }
    await save({ background: "image", textColor: value.textColor }, prepared.file);
  }

  function pickBackground(background: FrameBackground) {
    if (busy || background === value.background) return;
    if (background === "image" && !value.backgroundPath) {
      input.current?.click();
      return;
    }
    save({ background, textColor: value.textColor });
  }

  const hard = lowContrast(value);

  return (
    <div className="flex flex-col gap-4" aria-busy={busy}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Fond du tirage</legend>
        <div className="grid grid-cols-3 gap-2">
          {FRAME_BACKGROUND_IDS.map((id) => {
            const checked = id === value.background;
            return (
              <label
                key={id}
                data-testid={`frame-background-${id}`}
                className={`flex min-h-11 cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-2 text-sm font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                  checked ? "border-accent bg-accent-soft" : "border-border bg-background"
                }`}
              >
                <input
                  type="radio"
                  name="frame-background"
                  value={id}
                  checked={checked}
                  disabled={busy}
                  onChange={() => pickBackground(id)}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className="h-9 w-6 rounded-sm border border-border bg-cover bg-center"
                  style={{
                    backgroundColor: FRAME_BACKGROUNDS[id].color,
                    backgroundImage: id === "image" && backgroundUrl ? `url("${backgroundUrl}")` : undefined,
                  }}
                />
                {FRAME_BACKGROUNDS[id].label}
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
              busy ? "pointer-events-none opacity-60" : ""
            }`}
          >
            {value.backgroundPath ? "Remplacer l'image" : "Choisir une image"}
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png"
              disabled={busy}
              data-testid="frame-background-file"
              onChange={(e) => chosen(e.target.files?.[0])}
              className="sr-only"
            />
          </label>
          {pending && (
            <button
              type="button"
              disabled={busy}
              onClick={() => save({ background: "image", textColor: value.textColor }, pending)}
              className="min-h-11 rounded-full px-4 text-sm font-semibold text-accent"
            >
              Réessayer
            </button>
          )}
        </div>
        <p className="text-sm text-muted">
          Image en 1200 × 1800 px (10 × 15 cm), JPG ou PNG, 10 Mo au plus. Le centre est caché par la photo : le décor va
          dans les bords et le bas. Un autre format est recadré au centre.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Couleur du texte</legend>
        <div className="flex flex-wrap gap-3">
          {FRAME_TEXT_COLOR_IDS.map((id) => {
            const checked = id === value.textColor;
            return (
              <label
                key={id}
                data-testid={`frame-text-color-${id}`}
                className="flex cursor-pointer flex-col items-center gap-1 text-sm has-[:focus-visible]:[&>span:first-of-type]:ring-2 has-[:focus-visible]:[&>span:first-of-type]:ring-accent"
              >
                <input
                  type="radio"
                  name="frame-text-color"
                  value={id}
                  checked={checked}
                  disabled={busy}
                  onChange={() => save({ background: value.background, textColor: id })}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={`flex size-11 items-center justify-center rounded-full border-[3px] ${
                    checked ? "border-accent" : "border-transparent"
                  }`}
                >
                  <span
                    className="size-8 rounded-full border border-border"
                    style={{ backgroundColor: FRAME_TEXT_COLORS[id].line1 }}
                  />
                </span>
                <span className={checked ? "font-semibold" : ""}>{FRAME_TEXT_COLORS[id].label}</span>
              </label>
            );
          })}
        </div>
        {hard && (
          <p data-testid="frame-style-contrast" className="text-sm font-semibold text-danger">
            Peu lisible sur ce fond : choisissez une couleur plus contrastée.
          </p>
        )}
        {value.background === "image" && (
          <p className="text-sm text-muted">Vérifiez sur l&apos;aperçu que le texte reste lisible sur votre image.</p>
        )}
      </fieldset>

      {message && (
        <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-danger" : ""}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
