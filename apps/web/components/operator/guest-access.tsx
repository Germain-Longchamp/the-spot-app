"use client";

import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QrIcon } from "@/components/ui/icons";

interface Props {
  /**
   * Given by the operator panel (SCRUM-93): no card of its own (its section
   * has the title) and « Afficher le QR code en grand ».
   */
  eventName?: string;
  /** "/e/<token>": the full link uses the address the panel is open on. */
  accessPath: string;
  shortCode: string;
  eventOpen: boolean;
}

/**
 * The guests' way in, to print again or share: the QR code, its link and the
 * fallback code. Same settings as the event creation script, so a poster
 * printed from here reads as well (correction H, 1024 px, quiet zone).
 */
export function GuestAccess({ eventName, accessPath, shortCode, eventOpen }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  useEffect(() => {
    setUrl(`${window.location.origin}${accessPath}`);
  }, [accessPath]);

  useEffect(() => {
    if (!url) return;
    let active = true;
    QRCode.toDataURL(url, { errorCorrectionLevel: "H", width: 1024, margin: 4 })
      .then((data) => active && setQr(data))
      .catch(() => active && setQr(null));
    return () => {
      active = false;
    };
  }, [url]);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Lien copié.");
    } catch {
      // Some browsers refuse: the link stays selectable just below.
      setCopied("Copie impossible ici : sélectionnez le lien ci-dessous.");
    }
  }

  return (
    <Frame bare={eventName !== undefined}>
      {!eventOpen && (
        <p className="text-sm text-muted">
          L&apos;événement est fermé : ce QR code n&apos;ouvre plus rien tant
          qu&apos;il n&apos;est pas rouvert.
        </p>
      )}

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {qr ? (
          // A data URL made here: nothing for an image optimizer to do.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qr}
            alt="QR code d'accès des invités"
            data-testid="guest-qr"
            className="size-44 shrink-0 rounded-xl border border-divider"
          />
        ) : (
          <div className="size-44 shrink-0 animate-soft-pulse rounded-xl bg-background" />
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-sm text-muted">Code de secours</p>
          <p data-testid="short-code" className="font-mono text-2xl font-semibold tracking-widest">
            {shortCode}
          </p>
          <p className="text-sm text-muted">Lien d&apos;accès</p>
          <p
            data-testid="access-url"
            className="select-all break-all rounded-lg bg-background px-3 py-2 font-mono text-sm"
          >
            {url}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {eventName !== undefined && (
          <Button icon={<QrIcon size={20} />} onClick={() => setBig(true)}>
            Afficher le QR code en grand
          </Button>
        )}
        <Button variant="secondary" onClick={copy} disabled={!url}>
          Copier le lien
        </Button>
        {qr && (
          <a
            href={qr}
            download={`qr-${shortCode}.png`}
            className="inline-flex min-h-[52px] items-center justify-center rounded-2xl border border-border bg-surface px-6 font-semibold transition-transform active:scale-[0.97]"
          >
            Télécharger le QR code
          </a>
        )}
      </div>
      <p role="status" aria-live="polite" className="text-sm empty:hidden">
        {copied}
      </p>
      {big && eventName !== undefined && (
        <BigQr
          eventName={eventName}
          qr={qr}
          shortCode={shortCode}
          eventOpen={eventOpen}
          onClose={() => setBig(false)}
        />
      )}
    </Frame>
  );
}

function Frame({ bare, children }: { bare: boolean; children: React.ReactNode }) {
  if (bare) return <div className="flex flex-col gap-3">{children}</div>;
  return (
    <Card className="flex flex-col gap-3">
      <h3 className="font-semibold">Accès des invités</h3>
      {children}
    </Card>
  );
}

/**
 * SCRUM-93: the QR code over the whole screen, to show the guests or put on
 * a second screen. « Fermer » or Escape brings the panel back.
 */
function BigQr({
  eventName,
  qr,
  shortCode,
  eventOpen,
  onClose,
}: {
  eventName: string;
  qr: string | null;
  shortCode: string;
  eventOpen: boolean;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="QR code de l'événement"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-white p-6 text-center text-foreground"
    >
      <button
        ref={close}
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 inline-flex min-h-[52px] items-center rounded-2xl border border-border bg-surface px-6 font-semibold transition-transform active:scale-[0.97]"
      >
        Fermer
      </button>
      <h2 className="max-w-3xl break-words text-3xl font-bold sm:text-5xl">{eventName}</h2>
      <p className="text-lg sm:text-2xl">Scannez pour prendre votre photo et l&apos;imprimer</p>
      {!eventOpen && (
        <p className="rounded-xl bg-danger/10 px-4 py-2 font-semibold text-danger">
          L&apos;événement est fermé : ce QR code n&apos;ouvre plus rien tant qu&apos;il n&apos;est pas rouvert.
        </p>
      )}
      {qr ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={qr}
          alt="QR code d'accès des invités"
          data-testid="big-qr"
          className="aspect-square w-[min(60vh,80vw)] max-w-full"
        />
      ) : (
        <p className="flex aspect-square w-[min(60vh,80vw)] items-center justify-center rounded-xl bg-background text-muted">
          Préparation du QR code…
        </p>
      )}
      <p className="text-lg text-muted sm:text-2xl">
        Code de secours{" "}
        <span data-testid="big-short-code" className="font-mono font-bold tracking-widest text-foreground">
          {shortCode}
        </span>
      </p>
    </div>
  );
}
