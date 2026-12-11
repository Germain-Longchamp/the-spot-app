"use client";

import { useState } from "react";

export type SwitchOutcome = { kind: "applied"; value: boolean } | { kind: "error" } | { kind: "denied" };

/**
 * An on/off setting of the event, saved as soon as switched; back to where
 * it was if it was not saved (SCRUM-86, SCRUM-87).
 */
export function SettingSwitch({
  label,
  hint,
  testId,
  initial,
  savedText,
  onSave,
}: {
  label: string;
  hint: string;
  testId: string;
  initial: boolean;
  savedText: (value: boolean) => string;
  onSave: (value: boolean) => Promise<SwitchOutcome>;
}) {
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  async function toggle(next: boolean) {
    if (busy) return;
    setEnabled(next);
    setBusy(true);
    setMessage(null);
    let outcome: SwitchOutcome;
    try {
      outcome = await onSave(next);
    } catch {
      outcome = { kind: "error" };
    }
    if (outcome.kind === "applied") {
      setEnabled(outcome.value);
      setMessage({ error: false, text: savedText(outcome.value) });
    } else {
      setEnabled(!next);
      setMessage({
        error: true,
        text:
          outcome.kind === "denied"
            ? "Votre session a expiré. Reconnectez-vous."
            : "Le réglage n'a pas été enregistré. Vérifiez le réseau, puis réessayez.",
      });
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="font-semibold">{label}</span>
          <span className="text-sm text-muted">{hint}</span>
        </span>
        <span className="relative inline-flex shrink-0">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={busy}
            data-testid={testId}
            onChange={(e) => toggle(e.target.checked)}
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
      {message && (
        <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-danger" : ""}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
