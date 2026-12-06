"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CloseIcon } from "@/components/ui/icons";
import {
  PHOTO_INFO_SHORT,
  photoInfoPath,
  photoInfoSeen,
  rememberPhotoInfoSeen,
} from "@/lib/guest/photo-info";

/**
 * The short message about photos, once per phone (SCRUM-34). It blocks
 * nothing: the guest can take a photo straight away. Seen as soon as shown.
 */
export function PhotoInfoNotice({ token }: { token: string }) {
  // Decided after the first render: the server cannot know what this phone saw.
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (photoInfoSeen()) return;
    setShow(true);
    rememberPhotoInfoSeen();
  }, []);

  if (!show) return null;
  return (
    <section
      aria-label="Vos photos"
      data-testid="photo-info"
      className="relative flex flex-col gap-1 rounded-2xl bg-brand-soft p-4 pr-12 text-sm text-on-brand"
    >
      <p>{PHOTO_INFO_SHORT}</p>
      <Link href={photoInfoPath(token)} className="self-start font-semibold underline">
        En savoir plus
      </Link>
      <button
        type="button"
        onClick={() => setShow(false)}
        aria-label="Fermer le message"
        className="absolute right-1 top-1 flex size-11 items-center justify-center rounded-full"
      >
        <CloseIcon size={20} />
      </button>
    </section>
  );
}

/** Always at the bottom of the home, once the message is gone. */
export function PhotoInfoLink({ token }: { token: string }) {
  return (
    <Link
      href={photoInfoPath(token)}
      data-testid="photo-info-link"
      className="flex min-h-11 items-center justify-center text-sm text-muted underline"
    >
      À propos de vos données
    </Link>
  );
}
