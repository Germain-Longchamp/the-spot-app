"use client";

import { SettingSwitch } from "@/components/admin/setting-switch";
import type { PhotoFiltersResult } from "@/lib/admin/events";

export type PhotoFiltersOutcome = PhotoFiltersResult | { kind: "denied" };

/** « Proposer les filtres aux invités » (SCRUM-86, Germain 2026-12-11: on by default). */
export function PhotoFiltersToggle({
  initial,
  onSave,
}: {
  initial: boolean;
  onSave: (enabled: boolean) => Promise<PhotoFiltersOutcome>;
}) {
  return (
    <SettingSwitch
      label="Proposer les filtres aux invités"
      hint="Noir & blanc, sépia, chaleureux, vintage, ciné, sur « Votre photo »."
      testId="photo-filters-toggle"
      initial={initial}
      savedText={(on) =>
        on ? "Enregistré : les invités peuvent choisir un filtre." : "Enregistré : pas de filtre proposé aux invités."
      }
      onSave={async (enabled) => {
        const outcome = await onSave(enabled);
        return outcome.kind === "applied" ? { kind: "applied", value: outcome.photoFilters } : outcome;
      }}
    />
  );
}
