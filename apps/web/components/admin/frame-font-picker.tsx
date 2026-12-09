"use client";

import { useState } from "react";
import type { FrameFontResult } from "@/lib/admin/events";
import { FRAME_FONT_FAMILY } from "@/lib/print/fonts";
import { FRAME_FONT_IDS, FRAME_FONTS, type FrameFont } from "@/lib/print/layout";

export type FrameFontOutcome = FrameFontResult | { kind: "denied" };

const DENIED = "Votre session a expiré. Reconnectez-vous.";
const FAILED = "La police n'a pas été changée. Vérifiez le réseau, puis réessayez.";

/**
 * The title's font on the next prints (SCRUM-72): four choices, each showing
 * the event's title in it. Saved as soon as it is picked (nothing is lost: the
 * previous one is one tap away, and every change is traced).
 */
export function FrameFontPicker({
  title,
  value,
  onChange,
  onSave,
}: {
  title: string;
  value: FrameFont;
  onChange: (font: FrameFont) => void;
  onSave: (font: string) => Promise<FrameFontOutcome>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  async function pick(font: FrameFont) {
    if (busy || font === value) return;
    const previous = value;
    onChange(font);
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await onSave(font);
      if (outcome.kind === "applied") {
        onChange(outcome.frameFont);
        setMessage({
          error: false,
          text: `Police enregistrée : ${FRAME_FONTS[outcome.frameFont].label}, sur les prochains tirages.`,
        });
      } else {
        onChange(previous);
        setMessage({ error: true, text: outcome.kind === "denied" ? DENIED : FAILED });
      }
    } catch {
      onChange(previous);
      setMessage({ error: true, text: FAILED });
    }
    setBusy(false);
  }

  return (
    <fieldset className="flex flex-col gap-2" aria-busy={busy}>
      <legend className="mb-1 font-semibold">Police du titre</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FRAME_FONT_IDS.map((id) => {
          const font = FRAME_FONTS[id];
          const checked = id === value;
          return (
            <label
              key={id}
              data-testid={`frame-font-${id}`}
              className={`flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-xl border px-3 py-2 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                checked ? "border-accent bg-accent-soft" : "border-border bg-background"
              }`}
            >
              <input
                type="radio"
                name="frame-font"
                value={id}
                checked={checked}
                disabled={busy}
                onChange={() => pick(id)}
                className="sr-only"
              />
              <span
                aria-hidden
                className="truncate text-lg leading-snug"
                style={{ fontFamily: FRAME_FONT_FAMILY[id], fontWeight: font.weight }}
              >
                {title}
              </span>
              <span className="text-sm text-muted">
                {font.label} · {font.mood}
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-sm text-muted">Le sous-titre reste en Inter. Les tirages déjà demandés gardent leur police.</p>
      {message && (
        <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-danger" : ""}`}>
          {message.text}
        </p>
      )}
    </fieldset>
  );
}
