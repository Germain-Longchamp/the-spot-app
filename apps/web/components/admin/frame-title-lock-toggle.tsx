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
}: {
  locked: boolean;
  onSave: (locked: boolean) => Promise<FrameTitleLockOutcome>;
}) {
  return (
    <SettingSwitch
      label="Les invités peuvent modifier le titre"
      hint="Désactivé : le titre reste celui ci-dessus, les invités n'écrivent que la deuxième ligne."
      testId="frame-title-lock-toggle"
      initial={!locked}
      savedText={(editable) =>
        editable
          ? "Enregistré : les invités peuvent modifier le titre."
          : "Enregistré : le titre est figé, les invités n'écrivent que la deuxième ligne."
      }
      onSave={async (editable) => {
        const outcome = await onSave(!editable);
        return outcome.kind === "applied" ? { kind: "applied", value: !outcome.frameTitleLocked } : outcome;
      }}
    />
  );
}
