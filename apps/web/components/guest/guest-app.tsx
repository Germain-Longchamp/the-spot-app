"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EventIntro } from "@/components/guest/event-intro";
import { GuestFlow } from "@/components/guest/guest-flow";
import { Button } from "@/components/ui/button";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { Logo } from "@/components/ui/logo";
import { EntryOutcome, enterEvent, GuestEvent } from "@/lib/guest/enter-event";
import { shouldShowIntro } from "@/lib/guest/intro";
import { createClient } from "@/lib/supabase/client";

const messages = {
  invalid: "Ce lien n'est pas valide. Demandez le QR code à l'équipe sur place.",
  closed: "Cet événement est terminé. Merci de votre visite !",
  connection_lost:
    "Nous n'arrivons pas à ouvrir l'événement. Vérifiez votre connexion, puis réessayez.",
};

function Message({
  children,
  action,
}: {
  children: string;
  action?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md animate-screen-in flex-col justify-center gap-6 p-4">
      <Logo width={232} className="self-center" />
      <div className="flex flex-col gap-4 rounded-3xl bg-surface p-6 shadow-card">
        <p className="text-lg">{children}</p>
        {action}
      </div>
    </main>
  );
}

interface Props {
  token: string;
  /** What to show once the guest is in. The photo flow by default. */
  children?: (event: GuestEvent, guestId: string) => React.ReactNode;
}

/** Enters the event from its link, then hands over to the screen asked for. */
export function GuestApp({ token, children }: Props) {
  const [entry, setEntry] = useState<EntryOutcome | null>(null);
  // First opening of the event home on this phone (SCRUM-82).
  const [intro, setIntro] = useState(false);

  // Decided once per event: a second entry (retry, dev double run) must not
  // hide an intro that has just marked itself as seen.
  const introFor = useRef(new Map<string, boolean>());
  const ownScreen = Boolean(children);
  const enter = useCallback(async () => {
    setEntry(null);
    const outcome = await enterEvent(createClient(), token);
    if (!ownScreen && outcome.kind === "joined") {
      const id = outcome.event.id;
      if (!introFor.current.has(id)) introFor.current.set(id, shouldShowIntro(id));
      setIntro(introFor.current.get(id)!);
    }
    setEntry(outcome);
  }, [token, ownScreen]);

  useEffect(() => {
    enter();
  }, [enter]);

  // Last resort: the session ended anyway (refresh refused, another tab signed
  // out). The guest goes back in at once with a new one instead of meeting
  // refusals on every screen.
  const joined = entry?.kind === "joined";
  useEffect(() => {
    if (!joined) return;
    const { data } = createClient().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") enter();
    });
    return () => data.subscription.unsubscribe();
  }, [joined, enter]);

  if (!entry) return <LoadingScreen message="Ouverture de l'événement…" />;

  if (entry.kind === "connection_lost") {
    return (
      <Message action={<Button onClick={enter}>Réessayer</Button>}>
        {messages.connection_lost}
      </Message>
    );
  }

  if (entry.kind !== "joined") return <Message>{messages[entry.kind]}</Message>;

  if (children) return <>{children(entry.event, entry.guestId)}</>;
  if (intro) {
    const done = () => {
      introFor.current.set(entry.event.id, false);
      setIntro(false);
    };
    return <EventIntro event={entry.event} onDone={done} />;
  }
  return <GuestFlow event={entry.event} guestId={entry.guestId} token={token} />;
}
