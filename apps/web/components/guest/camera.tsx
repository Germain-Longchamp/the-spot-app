"use client";

import { useEffect, useRef, useState } from "react";
import { Screen } from "@/components/guest/screen";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { CloseIcon, RefreshIcon, SwitchCameraIcon } from "@/components/ui/icons";
import { centerCrop, PHOTO_RATIO } from "@/lib/print/layout";

type Facing = "environment" | "user";
type CameraState = "starting" | "ready" | "denied" | "unavailable" | "busy";

const JPEG_QUALITY = 0.92;

const messages: Record<"denied" | "unavailable" | "busy", string> = {
  denied:
    "Sans l'accès à la caméra, vous ne pouvez pas prendre de photo. Pour l'autoriser, ouvrez les réglages du site dans votre navigateur (l'icône à côté de l'adresse), puis touchez « Réessayer ».",
  unavailable:
    "La caméra n'est pas disponible dans cette application. Ouvrez ce lien dans Safari ou Chrome pour prendre votre photo.",
  busy: "La caméra est déjà utilisée par une autre application. Fermez-la, puis touchez « Réessayer ».",
};

function stateForError(error: unknown): CameraState {
  const name = (error as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "unavailable";
}

interface Props {
  onCapture: (photo: Blob) => void;
  onCancel: () => void;
  /** SCRUM-92: the event allows importing a photo, offered when the camera fails. */
  onImport?: () => void;
}

/**
 * The main way to get a photo (SCRUM-73, Germain 2026-12-09). When the camera
 * cannot start, the guest reads how to fix it and tries again; if the event
 * allows importing (SCRUM-92), a link offers a photo from the phone too.
 */
export function Camera({ onCapture, onCancel, onImport }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("starting");
  const [facing, setFacing] = useState<Facing>("environment");
  const [canSwitch, setCanSwitch] = useState(false);
  // A white flash on capture: the guest sees the photo was taken.
  const [flash, setFlash] = useState(0);
  // "Réessayer": asks the browser for the camera again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let active = true;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("unavailable");
        return;
      }
      try {
        setState("starting");
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (video.current) video.current.srcObject = stream;
        setState("ready");

        const devices = await navigator.mediaDevices.enumerateDevices();
        if (active) {
          setCanSwitch(
            devices.filter((device) => device.kind === "videoinput").length > 1
          );
        }
      } catch (error) {
        if (active) setState(stateForError(error));
      }
    }

    start();
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [facing, attempt]);

  function capture() {
    const source = video.current;
    if (!source?.videoWidth) return;

    // Only what the frame shows (SCRUM-65): the middle of the video in 4:5,
    // as the frame displays it with object-cover.
    const { videoWidth: width, videoHeight: height } = source;
    const zone = centerCrop(width, height);
    const sx = Math.round(zone.x * width);
    const sy = Math.round(zone.y * height);
    const sw = Math.round(zone.w * width);
    const sh = Math.round(zone.h * height);
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext("2d")?.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    setFlash((count) => count + 1);
    canvas.toBlob(
      (photo) => {
        if (photo) onCapture(photo);
      },
      "image/jpeg",
      JPEG_QUALITY
    );
  }

  if (state === "denied" || state === "unavailable" || state === "busy") {
    return (
      <Screen
        stepKey="camera-error"
        back={{ label: "Retour", onClick: onCancel }}
        title="Caméra indisponible"
        footer={
          <>
            <Button icon={<RefreshIcon size={20} />} onClick={() => setAttempt((n) => n + 1)}>
              Réessayer
            </Button>
            {onImport && (
              <button
                type="button"
                onClick={onImport}
                className="min-h-11 self-center px-3 text-sm font-semibold text-accent underline underline-offset-4"
              >
                ou importer depuis vos photos
              </button>
            )}
          </>
        }
      >
        <ErrorMessage>{messages[state]}</ErrorMessage>
      </Screen>
    );
  }

  const round =
    "flex size-12 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition-transform active:scale-90";

  return (
    <main className="fixed inset-0 flex flex-col bg-black text-white">
      <div className="relative min-h-0 flex-1">
        {/* The frame of the print (SCRUM-65): always upright, 4:5, the rest
            dark. What is inside is what will be printed. */}
        <div className="absolute inset-0 flex items-center justify-center [container-type:size]">
          <div
            data-testid="camera-frame"
            className="relative overflow-hidden rounded-sm ring-1 ring-white/50"
            style={{
              width: `min(100cqw, calc(100cqh * ${PHOTO_RATIO}))`,
              aspectRatio: `${PHOTO_RATIO}`,
            }}
          >
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              aria-label="Aperçu de la caméra"
              className={`size-full object-cover ${
                facing === "user" ? "-scale-x-100" : ""
              }`}
            />
          </div>
        </div>
        {state === "starting" && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-lg">
            Autorisez la caméra pour prendre votre photo.
          </p>
        )}
        {flash > 0 && (
          <span
            key={flash}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 animate-flash bg-white"
          />
        )}

        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
          <button type="button" aria-label="Retour" onClick={onCancel} className={round}>
            <CloseIcon size={24} />
          </button>
          {canSwitch && (
            <button
              type="button"
              aria-label="Changer de caméra"
              onClick={() =>
                setFacing((current) =>
                  current === "user" ? "environment" : "user"
                )
              }
              className={round}
            >
              <SwitchCameraIcon size={24} />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3 bg-black px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
        <button
          type="button"
          aria-label="Prendre la photo"
          onClick={capture}
          disabled={state !== "ready"}
          className="flex size-20 items-center justify-center rounded-full border-4 border-white transition-transform active:scale-90 disabled:opacity-40"
        >
          <span className="size-[60px] rounded-full bg-white" />
        </button>
        <p className="text-sm text-white/80">Ce qui est dans le cadre sera imprimé</p>
      </div>
    </main>
  );
}
