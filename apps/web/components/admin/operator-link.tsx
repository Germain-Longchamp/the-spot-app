"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export type ResetOutcome = { operatorPath: string } | { kind: "denied" } | null;

/** Shown once: only its hash is stored, so it cannot be displayed again. */
export function OperatorLink({ path }: { path: string }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => setUrl(`${window.location.origin}${path}`), [path]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Lien copié.");
    } catch {
      setCopied("Copie impossible ici : sélectionnez le lien.");
    }
  }

  return (
    <div data-testid="operator-link" className="flex flex-col gap-2 rounded-xl bg-brand-soft p-3 text-on-brand">
      <p className="font-semibold">Lien du panneau opérateur</p>
      <p className="text-sm">
        Notez-le ou ouvrez-le sur la tablette du salon maintenant : il ne sera plus affiché. En
        cas de perte, créez-en un nouveau.
      </p>
      <p data-testid="operator-url" className="select-all break-all rounded-lg bg-surface px-3 py-2 font-mono text-sm">
        {url}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copy}>
          Copier le lien opérateur
        </Button>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[52px] items-center justify-center rounded-2xl border border-border bg-surface px-6 font-semibold"
        >
          Ouvrir le panneau
        </a>
      </div>
      <p role="status" aria-live="polite" className="text-sm empty:hidden">
        {copied}
      </p>
    </div>
  );
}

