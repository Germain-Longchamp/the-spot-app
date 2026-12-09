"use client";

import { useRouter } from "next/navigation";
import {
  createEventAction,
  exportPhotosAction,
  purgeEventAction,
  resetOperatorLinkAction,
  setFrameFontAction,
  setFrameTitleAction,
} from "@/app/admin/actions";
import { AdminEvents } from "@/components/admin/admin-events";
import { AdminDenied } from "@/components/admin/admin-login";
import type { AdminEvent } from "@/lib/admin/events";
import { createClient } from "@/lib/supabase/client";

function useSignOut() {
  const router = useRouter();
  return async () => {
    await createClient().auth.signOut();
    router.refresh();
  };
}

export function LiveAdminEvents({ events, email }: { events: AdminEvent[]; email: string }) {
  const router = useRouter();
  const signOut = useSignOut();

  return (
    <AdminEvents
      events={events}
      email={email}
      onCreate={async (input) => {
        const outcome = await createEventAction(input);
        router.refresh();
        return outcome;
      }}
      onReset={resetOperatorLinkAction}
      onFrameTitle={async (eventId, title) => {
        const outcome = await setFrameTitleAction(eventId, title);
        router.refresh();
        return outcome;
      }}
      onFrameFont={async (eventId, font) => {
        const outcome = await setFrameFontAction(eventId, font);
        router.refresh();
        return outcome;
      }}
      onExport={exportPhotosAction}
      onPurge={async (eventId, confirmName) => {
        const outcome = await purgeEventAction(eventId, confirmName);
        router.refresh();
        return outcome;
      }}
      onSignOut={signOut}
    />
  );
}

export function LiveAdminDenied({ email }: { email: string | null }) {
  return <AdminDenied email={email} onSignOut={useSignOut()} />;
}
