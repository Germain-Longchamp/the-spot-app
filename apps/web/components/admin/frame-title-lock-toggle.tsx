"use client";

import { SettingSwitch } from "@/components/admin/setting-switch";
import type { FrameTitleLockResult } from "@/lib/admin/events";

export type FrameTitleLockOutcome = FrameTitleLockResult | { kind: "denied" };

/**
 * « Les invités peuvent modifier le titre » (SCRUM-87): on by default; off,
 * the guests write only the second line, the server keeps the title.
 */
export function FrameTitleLockToggle({
  locked,
  onSave,
  onApplied,
}: {
  locked: boolean;
  onSave: (locked: boolean) => Promise<FrameTitleLockOutcome>;
  /** The title is now locked or not. */
  onApplied?: (locked: boolean) => void;
}) {
  return (
    <SettingSwitch
      label="Les invités peuvent modifier le titre"
      hint="Désactivé : le titre reste le texte ci-dessus, les invités n'écrivent que la deuxième ligne."
      testId="frame-title-lock-toggle"
      initial={!locked}
      onApplied={(editable) => onApplied?.(!editable)}
      onSave={async (editable) => {
        const outcome = await onSave(!editable);
        return outcome.kind === "applied" ? { kind: "applied", value: !outcome.frameTitleLocked } : outcome;
      }}
    />
  );
}
