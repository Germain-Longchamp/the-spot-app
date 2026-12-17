"use client";

import { SettingSwitch } from "@/components/admin/setting-switch";
import type { PhotoImportResult } from "@/lib/admin/events";

export type PhotoImportOutcome = PhotoImportResult | { kind: "denied" };

/** « Les invités peuvent importer une photo » (SCRUM-92, Germain 2026-12-17: off by default). */
export function PhotoImportToggle({
  initial,
  onSave,
  onApplied,
}: {
  initial: boolean;
  onSave: (enabled: boolean) => Promise<PhotoImportOutcome>;
  onApplied?: (enabled: boolean) => void;
}) {
  return (
    <SettingSwitch
      label="Les invités peuvent importer une photo"
      hint="Un lien discret sous « Prendre une photo » ouvre les photos de leur téléphone."
      testId="photo-import-toggle"
      initial={initial}
      onApplied={onApplied}
      onSave={async (enabled) => {
        const outcome = await onSave(enabled);
        return outcome.kind === "applied" ? { kind: "applied", value: outcome.photoImport } : outcome;
      }}
    />
  );
}
