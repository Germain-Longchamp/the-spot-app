"use client";

import { useEffect, useState } from "react";
import { eventDateText } from "@/components/guest/event-home";
import { CameraIcon, HandIcon, PrinterIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";
import type { GuestEvent } from "@/lib/guest/enter-event";
import { markIntroSeen } from "@/lib/guest/intro";

/**
 * First opening of an event (SCRUM-82, Germain's mockup of 2026-12-11): a
 * flash, the logo, the event's name, then the three steps; about 4.5 s, then
 * "C'est parti". "Passer" from 0.8 s. Shown once per event on this phone.
 * The phone asks for less motion: everything fades in at once.
 */

const STEPS = [
  { label: "Prenez une photo", icon: CameraIcon, tint: "bg-accent-soft" },
  { label: "Imprimez-la", icon: PrinterIcon, tint: "bg-accent-soft" },
  { label: "Récupérez-la", icon: HandIcon, tint: "bg-brand-soft" },
];

export function EventIntro({ event, onDone }: { event: GuestEvent; onDone: () => void }) {
  const [still, setStill] = useState(false);

  useEffect(() => {
    // Seen as soon as shown: a reload goes straight to the home.
    markIntroSeen(event.id);
    setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, [event.id]);

  // Each piece: its own entrance, or one fade for all when motion is reduced.
  const at = (delay: string) =>
    still ? {} : { animationDelay: delay };
  const rise = still ? "" : "animate-intro-rise";

  return (
    <main
      data-testid="event-intro"
      data-still={still}
      className={`fixed inset-0 z-50 overflow-y-auto bg-background ${still ? "animate-fade-in" : ""}`}
    >
      <div className="relative mx-auto flex min-h-full max-w-md flex-col items-center px-6 pb-6 pt-4 [--intro-drop:22vh] short:pb-4 short:pt-2">
        <button
          type="button"
          onClick={onDone}
          style={at("0.8s")}
          className={`absolute right-3 top-2 z-20 min-h-[44px] px-3 text-[15px] font-medium text-muted ${still ? "" : "animate-fade-in"}`}
        >
          Passer
        </button>

        <div className={`mt-8 short:-mb-4 short:mt-0 ${still ? "" : "animate-intro-logo"}`}>
          <Logo width={232} />
        </div>

        <div style={at("1.9s")} className={`-mt-3 flex flex-col items-center gap-1 text-center ${rise}`}>
          {event.eventDate && (
            <p className="text-xs uppercase tracking-[0.18em] text-muted">
              {eventDateText(event.eventDate)}
            </p>
          )}
          <h1 className="break-words text-[30px] font-extrabold leading-tight text-accent short:text-2xl">
            {event.name}
          </h1>
        </div>

        <ol aria-label="Comment ça marche" className="mt-6 flex w-full flex-col gap-2.5 short:mt-4 short:gap-2">
          {STEPS.map((step, i) => (
            <li
              key={step.label}
              style={at(`${2.6 + i * 0.5}s`)}
              className={`relative flex items-center gap-3.5 rounded-2xl bg-surface p-3 shadow-card short:py-2 ${rise} ${i === 1 ? "z-10" : ""}`}
            >
              <span
                aria-hidden="true"
                className={`relative flex size-11 shrink-0 items-center justify-center rounded-[14px] ${step.tint} text-accent`}
              >
                {i === 1 && !still && (
                  // The little print sliding out of the printer.
                  <span
                    data-testid="intro-print"
                    style={{ animationDelay: "3.4s" }}
                    className="absolute left-[13px] top-[30px] h-[26px] w-[18px] animate-intro-print rounded-[2px] border border-divider bg-surface px-[2px] pb-[6px] pt-[2px] shadow-lift"
                  >
                    <span className="block size-full rounded-[1px] bg-brand" />
                  </span>
                )}
                <step.icon size={24} className="relative" />
              </span>
              <span className="flex flex-col">
                <span aria-hidden="true" className="text-xs font-bold text-accent">
                  {i + 1}
                </span>
                <span className="text-[17px] font-bold">{step.label}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="min-h-4 flex-1" />
        <button
          type="button"
          onClick={onDone}
          style={at("4.4s")}
          className={`min-h-[56px] w-full rounded-2xl bg-accent text-[17px] font-bold text-on-accent shadow-lift transition-transform active:scale-[0.97] ${rise}`}
        >
          C&apos;est parti
        </button>
      </div>
      {!still && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 animate-flash bg-surface [animation-duration:600ms]" />
      )}
    </main>
  );
}
