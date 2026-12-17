"use client";

import { useEffect, useState } from "react";
import { Camera } from "@/components/guest/camera";
import { PrintBanner, useAlbum } from "@/components/guest/album";
import { EventHome } from "@/components/guest/event-home";
import { PhotoPreview } from "@/components/guest/photo-preview";
import { Prints } from "@/components/guest/prints";
import type { GuestEvent } from "@/lib/guest/enter-event";
import { countGalleryPhotos, PRINTS_HASH, TAKE_PHOTO_HASH } from "@/lib/guest/gallery";
import { createClient } from "@/lib/supabase/client";

type Screen =
  | { name: "home" }
  | { name: "camera" }
  | { name: "preview"; photo: Blob }
  | { name: "prints" };

interface Props {
  event: GuestEvent;
  guestId: string;
  token: string;
}

/** The steps stay on one page: the photo must not leave the phone before the guest validates it. */
export function GuestFlow({ event, guestId, token }: Props) {
  const [screen, setScreen] = useState<Screen>({ name: "home" });

  const home = () => setScreen({ name: "home" });

  // "Prendre une photo" from the gallery (SCRUM-54): straight to the camera,
  // and the hash goes, so a reload lands on the home.
  // From a photo of the gallery (SCRUM-55): straight to "Vos tirages".
  useEffect(() => {
    const hash = window.location.hash;
    if (hash !== `#${TAKE_PHOTO_HASH}` && hash !== `#${PRINTS_HASH}`) return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    setScreen(hash === `#${PRINTS_HASH}` ? { name: "prints" } : { name: "camera" });
  }, []);
  const openPrints = () => setScreen({ name: "prints" });
  const galleryHref = `/e/${token}/galerie`;

  // Read only on the screens that show it: never while taking a photo.
  const albumShown = screen.name === "home" || screen.name === "prints";
  const album = useAlbum(event.id, guestId, albumShown);
  const items = album.items ?? [];

  // The number under the gallery entry, read again each time the home shows.
  const [galleryCount, setGalleryCount] = useState<number | null>(null);
  const onHome = screen.name === "home";
  useEffect(() => {
    if (!onHome) return;
    let active = true;
    const scope = event.galleryEnabled && event.galleryVisible ? "shared" : "mine";
    countGalleryPhotos(createClient(), event.id, scope).then(
      (count) => active && count !== null && setGalleryCount(count)
    );
    return () => {
      active = false;
    };
  }, [onHome, event.id, event.galleryEnabled, event.galleryVisible]);

  return (
    <>
      {screen.name === "camera" && (
        <Camera
          onCapture={(photo) => setScreen({ name: "preview", photo })}
          onCancel={home}
        />
      )}

      {screen.name === "preview" && (
        <PhotoPreview
          photo={screen.photo}
          eventId={event.id}
          guestId={guestId}
          galleryEnabled={event.galleryEnabled}
          galleryVisible={event.galleryVisible}
          frameTitle={event.frameTitle}
          frameFont={event.frameFont}
          frameBackground={event.frameBackground}
          frameBackgroundPath={event.frameBackgroundPath}
          frameTextColor={event.frameTextColor}
          photoFilters={event.photoFilters}
          frameTitleLocked={event.frameTitleLocked}
          frameAmbiance={event.frameAmbiance}
          offeredAmbiances={event.offeredAmbiances}
          galleryHref={galleryHref}
          onDone={home}
          onAnother={() => setScreen({ name: "camera" })}
          onOpenPrints={openPrints}
        />
      )}

      {/* A photo that vanished meanwhile (removed by the team): back home. */}
      {screen.name === "home" && (
        <EventHome
          event={event}
          token={token}
          onTakePhoto={() => setScreen({ name: "camera" })}
          banner={<PrintBanner items={items} onOpen={openPrints} />}
          galleryCount={galleryCount}
        />
      )}

      {screen.name === "prints" && (
        <Prints
          items={items}
          offline={album.offline}
          eventId={event.id}
          onBack={home}
          onTakePhoto={() => setScreen({ name: "camera" })}
        />
      )}
    </>
  );
}
