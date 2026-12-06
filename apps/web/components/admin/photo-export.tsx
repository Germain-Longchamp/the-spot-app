"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DownloadIcon } from "@/components/ui/icons";
import type { ExportResult } from "@/lib/admin/export";
import { buildExportZip, type ExportProgress } from "@/lib/admin/export-zip";

export type ExportOutcome = ExportResult | { kind: "denied" };

type State =
  | { step: "idle" }
  | { step: "listing" }
  | { step: "building"; progress: ExportProgress }
  | { step: "done"; added: number; missing: number }
  | { step: "error"; text: string };

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

export const exportMessages = {
  empty: "Aucune photo à exporter pour cet événement.",
  denied: "Votre session a expiré. Reconnectez-vous.",
  failed: "L'export n'a pas abouti. Vérifiez le réseau, puis réessayez.",
} as const;

/** Saves the zip under its name, as a download. */
function save(zip: Blob, name: string) {
  const url = URL.createObjectURL(zip);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Long enough for the browser to start saving the file.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Every photo of the event in one zip (SCRUM-33), for the organiser. The
 * page stays open while the zip is built; the progress says where it is.
 */
export function PhotoExport({ onExport }: { onExport: () => Promise<ExportOutcome> }) {
  const [state, setState] = useState<State>({ step: "idle" });
  const running = useRef(false);

  async function start() {
    if (running.current) return;
    running.current = true;
    setState({ step: "listing" });
    try {
      const outcome = await onExport();
      if (outcome.kind !== "ready") {
        const text =
          outcome.kind === "empty"
            ? exportMessages.empty
            : outcome.kind === "denied"
              ? exportMessages.denied
              : exportMessages.failed;
        setState({ step: "error", text });
      } else {
        const zip = await buildExportZip(outcome.files, (progress) =>
          setState({ step: "building", progress }),
        );
        if (zip.kind === "done" && zip.added > 0) {
          save(zip.zip, outcome.zipName);
          setState({ step: "done", added: zip.added, missing: zip.missing });
        } else {
          setState({ step: "error", text: exportMessages.failed });
        }
      }
    } catch {
      setState({ step: "error", text: exportMessages.failed });
    }
    running.current = false;
  }

  const busy = state.step === "listing" || state.step === "building";
  let status: string | null = null;
  if (state.step === "listing") status = "Préparation de l'export…";
  if (state.step === "building") {
    status = `Préparation : ${state.progress.done} sur ${plural(state.progress.total, "photo")}. Gardez cette page ouverte.`;
  }
  if (state.step === "done") {
    status = `Export terminé : ${plural(state.added, "photo")} dans le fichier zip.`;
    if (state.missing > 0) {
      status += ` ${plural(state.missing, "photo")} introuvable${state.missing > 1 ? "s" : ""}, non incluse${state.missing > 1 ? "s" : ""}.`;
    }
  }

  return (
    <section aria-label="Export des photos" className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <p className="font-semibold">Photos de l&apos;événement</p>
      <p className="-mt-1 text-sm text-muted">
        Toutes les photos envoyées, partagées ou non, dans un fichier zip. Les photos supprimées
        n&apos;y sont pas.
      </p>
      <Button
        variant="secondary"
        icon={<DownloadIcon />}
        disabled={busy}
        onClick={start}
        className="self-start"
      >
        Exporter les photos
      </Button>
      {state.step === "building" && (
        <progress
          aria-label="Avancement de l'export"
          value={state.progress.done}
          max={state.progress.total}
          className="h-2 w-full max-w-xs accent-accent"
        />
      )}
      <p role="status" aria-live="polite" className="text-sm empty:hidden">
        {status}
      </p>
      {state.step === "error" && (
        <p role="alert" className="text-sm text-danger">
          {state.text}
        </p>
      )}
    </section>
  );
}
