"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** As the rest of the home (gallery, prints): every 5 seconds. */
export const HOME_NOTICE_POLL_MS = 5_000;

type Notice = "unavailable" | "paused" | null;

export const HOME_NOTICES: Record<Exclude<Notice, null>, string> = {
  unavailable: "L'impression est momentanément indisponible. Vous pouvez quand même prendre vos photos.",
  paused: "Les impressions reprennent bientôt.",
};

/**
 * A quiet line under the home's two actions, only when printing is down
 * (SCRUM-70, Germain 2026-11-17: no green dot when all is well). Down: the
 * print computer is silent or the printer is in fault (get_printer_status,
 * SCRUM-26), or the team paused printing (get_print_availability). Down beats
 * paused. A failed read (the guest's network) changes nothing: the last known
 * state stays. Only read while the home is on screen and the page visible.
 */
export function HomePrintNotice({ eventId }: { eventId: string }) {
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    async function check() {
      if (document.visibilityState === "hidden") return;
      const [printer, availability] = await Promise.all([
        supabase.rpc("get_printer_status", { p_event_id: eventId }),
        supabase.rpc("get_print_availability", { p_event_id: eventId }),
      ]);
      if (!active) return;
      const online = printer.error ? null : printer.data === true;
      const paused = availability.error ? null : availability.data === "paused";
      setNotice((last) => {
        if (online === false) return "unavailable";
        if (online === null) {
          // Unread: keep what was shown, unless the pause is known to be over.
          if (last === "unavailable") return last;
          return paused === null ? last : paused ? "paused" : null;
        }
        if (paused === null) return last === "paused" ? last : null;
        return paused ? "paused" : null;
      });
    }

    check().catch(() => undefined);
    const timer = setInterval(() => check().catch(() => undefined), HOME_NOTICE_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [eventId]);

  return (
    <p
      data-testid="home-print-notice"
      data-notice={notice ?? "none"}
      aria-live="polite"
      className={notice ? "-mt-2 flex items-start gap-2 px-1 text-[13px] leading-snug text-muted" : "sr-only"}
    >
      {notice && (
        <>
          <span
            aria-hidden="true"
            className={`mt-[5px] size-2 shrink-0 rounded-full ${notice === "unavailable" ? "bg-danger" : "bg-muted"}`}
          />
          {HOME_NOTICES[notice]}
        </>
      )}
    </p>
  );
}
