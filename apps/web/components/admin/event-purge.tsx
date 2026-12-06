"use client";

import { FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AdminEvent } from "@/lib/admin/events";
import type { PurgeReport, PurgeResult } from "@/lib/admin/purge";

export type PurgeOutcome = PurgeResult | { kind: "denied" };

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

export const purgeMessages = {
  open: "L'événement est encore ouvert. Fermez-le d'abord depuis le panneau opérateur (Paramètres), puis revenez ici.",
  wrongName: "Le nom saisi ne correspond pas. Rien n'a été supprimé.",
  interrupted:
    "La suppression s'est interrompue avant la fin. Vérifiez le réseau, puis relancez-la : elle reprendra là où elle s'est arrêtée.",
  denied: "Votre session a expiré. Reconnectez-vous.",
  failed: "La suppression n'a pas pu commencer. Rien n'a été supprimé. Réessayez dans un instant.",
} as const;

/** "152 photos (304 fichiers), 87 tirages et 64 invités supprimés." */
export function reportText(report: PurgeReport): string {
  return (
    `${plural(report.photos, "photo")} (${plural(report.files, "fichier")}), ` +
    `${plural(report.prints, "tirage")} et ${plural(report.guests, "invité")} supprimés.`
  );
}

const sameName = (typed: string, name: string) => typed.trim() === name.trim();

/**
 * Deleting every piece of data of a closed event (SCRUM-35). Irreversible:
 * the photos are recalled for export first, and the event's name must be
 * typed. Only a closed event offers it.
 */
export function EventPurge({
  event,
  onPurge,
  onPurged,
}: {
  event: AdminEvent;
  onPurge: (confirmName: string) => Promise<PurgeOutcome>;
  onPurged: (report: PurgeReport) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  if (event.open) {
    return (
      <section aria-label="Suppression des données" className="flex flex-col gap-1 rounded-xl border border-border p-3">
        <p className="font-semibold">Supprimer les données</p>
        <p className="text-sm text-muted">
          Possible une fois l&apos;événement fermé, depuis le panneau opérateur (Paramètres).
        </p>
      </section>
    );
  }

  async function purge(e: FormEvent) {
    e.preventDefault();
    if (running.current || !sameName(typed, event.name)) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const outcome = await onPurge(typed);
      if (outcome.kind === "purged") {
        onPurged(outcome.report);
      } else if (outcome.kind === "already_purged") {
        onPurged({ photos: 0, prints: 0, guests: 0, files: 0 });
      } else {
        setError(
          outcome.kind === "open"
            ? purgeMessages.open
            : outcome.kind === "wrong_name"
              ? purgeMessages.wrongName
              : outcome.kind === "interrupted"
                ? purgeMessages.interrupted
                : outcome.kind === "denied"
                  ? purgeMessages.denied
                  : purgeMessages.failed,
        );
      }
    } catch {
      // The answer was lost: the purge may have started, so it must be run again.
      setError(purgeMessages.interrupted);
    }
    running.current = false;
    setBusy(false);
  }

  return (
    <section aria-label="Suppression des données" className="flex flex-col gap-2 rounded-xl border border-danger/40 p-3">
      <p className="font-semibold">Supprimer les données</p>
      {event.purging ? (
        <p role="alert" className="text-sm text-danger">
          Une suppression a commencé sans se terminer. Relancez-la pour effacer ce qui reste.
        </p>
      ) : (
        <p className="-mt-1 text-sm text-muted">
          Photos, tirages, invités et réglages, définitivement. Le QR code ne mènera plus à rien.
        </p>
      )}

      {confirming ? (
        <form
          onSubmit={purge}
          role="alertdialog"
          aria-label="Confirmer la suppression"
          noValidate
          className="flex flex-col gap-3 rounded-xl bg-accent-soft p-3"
        >
          <p className="text-sm font-semibold">
            Avez-vous exporté les photos ? Après la suppression, elles seront perdues pour de bon,
            sans retour possible.
          </p>
          <label className="flex flex-col gap-1 text-sm">
            <span>
              Pour confirmer, tapez le nom de l&apos;événement : <strong>{event.name}</strong>
            </span>
            <input
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              spellCheck={false}
              className="min-h-[52px] rounded-2xl border border-border bg-background px-4 text-base"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="ghost"
              loading={busy}
              disabled={!sameName(typed, event.name)}
              className="bg-danger text-surface hover:bg-danger active:bg-danger"
            >
              Supprimer définitivement
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setTyped("");
                setError(null);
              }}
            >
              Annuler
            </Button>
          </div>
          {busy && (
            <p role="status" className="text-sm">
              Suppression en cours… Gardez cette page ouverte.
            </p>
          )}
        </form>
      ) : (
        <Button variant="secondary" onClick={() => setConfirming(true)} className="self-start">
          {event.purging ? "Relancer la suppression…" : "Supprimer toutes les données…"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
