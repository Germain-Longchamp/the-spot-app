"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { AdminButton } from "@/components/admin/ui/button";
import type { CreateEventInput, CreateEventResult } from "@/lib/admin/events";

export type CreateOutcome = CreateEventResult | { kind: "denied" };

export const DENIED = "Votre session a expiré. Reconnectez-vous.";
export const FAILED = "L'action n'a pas abouti. Vérifiez le réseau, puis réessayez.";

const field = "min-h-11 rounded-lg border border-border bg-surface px-3 font-normal outline-none focus:border-accent";

/** Name and date (SCRUM-49), in the "Nouvel événement" panel (SCRUM-74). */
export function CreateEventForm({
  onCreate,
  onCreated,
}: {
  onCreate: (input: CreateEventInput) => Promise<CreateOutcome>;
  onCreated: (eventId: string, operatorPath: string) => void;
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept until the event exists: a retry after a lost answer is the same
  // request, and gives the same event back.
  const key = useRef<string | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    key.current ??= crypto.randomUUID();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (!name.trim()) {
      setError("Donnez un nom à l'événement.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    key.current ??= crypto.randomUUID();
    try {
      const outcome = await onCreate({ name, date, creationKey: key.current });
      if (outcome.kind === "created" || outcome.kind === "existing") {
        key.current = crypto.randomUUID();
        onCreated(outcome.event.id, outcome.operatorPath);
        // Busy until the sheet opens: no second event in between.
        return;
      }
      setError(outcome.kind === "invalid" ? outcome.message : outcome.kind === "denied" ? DENIED : FAILED);
    } catch {
      setError(FAILED);
    }
    sending.current = false;
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate aria-label="Créer un événement">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Nom de l&apos;événement
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          placeholder="Mariage Dupont"
          autoFocus
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Date (facultative)
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <AdminButton type="submit" variant="primary" loading={busy} className="self-start">
        Créer l&apos;événement
      </AdminButton>
      <p className="text-sm text-muted">
        Vous arriverez sur sa fiche, avec son QR code et le lien du panneau opérateur.
      </p>
    </form>
  );
}
