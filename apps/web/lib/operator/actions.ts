import type { SupabaseClient } from "@supabase/supabase-js";

export type OperatorAction =
  | { type: "start" | "retry" | "cancel"; jobId: string }
  | { type: "pause" | "resume" }
  | { type: "delete_photo"; photoId: string }
  | { type: "gallery"; enabled: boolean; visible: boolean }
  | { type: "print_limit"; limit: number | null }
  | { type: "auto_print"; enabled: boolean }
  | { type: "close" | "reopen" };

const messages: Record<string, string> = {
  started: "Impression lancée.",
  busy: "Une impression est déjà en cours. Attendez sa fin pour lancer la suivante.",
  paused: "Les impressions sont en pause. Reprenez-les pour lancer celle-ci.",
  agent_offline:
    "L'imprimante n'est pas prête : impossible de lancer cette impression. La cause est indiquée en haut du panneau.",
  not_pending: "Cette demande a déjà été traitée.",
  refused: "Cette action n'est plus possible : la demande a changé d'état.",
  not_found: "Cette demande est introuvable.",
  invalid: "Cette valeur n'est pas valable.",
};

const deletion: Record<string, string> = {
  applied: "La photo est supprimée : elle a disparu de la galerie.",
  already_deleted: "Cette photo n'existe plus : elle a déjà été supprimée.",
  print_in_progress:
    "Cette photo a une impression en attente ou à vérifier. Annulez-la ou attendez sa fin, puis supprimez la photo.",
  not_found: "Cette photo est introuvable.",
};

const filesLeft =
  "La photo a disparu de la galerie, mais son fichier n'a pas pu être effacé. Touchez de nouveau « Supprimer » pour finir.";

const applied: Record<OperatorAction["type"], string> = {
  start: "Impression lancée.",
  retry: "La demande est relancée.",
  cancel: "La demande est annulée.",
  pause: "Les impressions sont en pause.",
  resume: "Les impressions ont repris.",
  delete_photo: deletion.applied,
  gallery: "Les réglages de la galerie sont enregistrés.",
  print_limit: "La limite d'impressions est enregistrée.",
  auto_print: "",
  close: "L'événement est fermé : plus de nouvelles photos ni d'impressions.",
  reopen: "L'événement est rouvert.",
};

const failure = "L'action n'a pas abouti. Réessayez dans un instant.";

/** A refusal or a failure, as opposed to an applied action (SCRUM-93: « Enregistré »). */
export function actionFailed(message: string): boolean {
  return (
    message === failure ||
    message === filesLeft ||
    Object.entries(messages).some(([key, text]) => key !== "started" && text === message) ||
    Object.entries(deletion).some(([key, text]) => key !== "applied" && text === message)
  );
}

/** What the switch did, including the requests it sent to the printer. */
export function autoPrintMessage(enabled: boolean, authorized: number): string {
  if (!enabled) {
    return "Validation de chaque tirage : les nouvelles demandes attendent votre feu vert.";
  }
  const sent =
    authorized === 0
      ? ""
      : authorized === 1
        ? " La demande en attente part à l'impression."
        : ` Les ${authorized} demandes en attente partent à l'impression.`;
  return `Impression automatique : les tirages partent sans validation.${sent}`;
}

function call(
  eventId: string,
  action: Exclude<OperatorAction, { type: "delete_photo" }>,
) {
  switch (action.type) {
    case "start":
      return {
        fn: "start_print_job",
        args: { p_event_id: eventId, p_job_id: action.jobId },
      };
    case "retry":
    case "cancel":
      return {
        fn: "operator_job_action",
        args: {
          p_event_id: eventId,
          p_job_id: action.jobId,
          p_action: action.type,
        },
      };
    case "pause":
    case "resume":
      return {
        fn: "set_printing_paused",
        args: { p_event_id: eventId, p_paused: action.type === "pause" },
      };
    case "gallery":
      return {
        fn: "set_gallery",
        args: {
          p_event_id: eventId,
          p_enabled: action.enabled,
          p_visible: action.visible,
        },
      };
    case "print_limit":
      return {
        fn: "set_print_limit",
        args: { p_event_id: eventId, p_limit: action.limit },
      };
    case "auto_print":
      return {
        fn: "set_auto_print",
        args: { p_event_id: eventId, p_enabled: action.enabled },
      };
    case "close":
    case "reopen":
      return {
        fn: "set_event_open",
        args: { p_event_id: eventId, p_open: action.type === "reopen" },
      };
  }
}

/** Runs an action for one event, and returns the sentence to show the team. */
export async function runOperatorAction(
  client: SupabaseClient,
  eventId: string,
  action: OperatorAction,
): Promise<string> {
  if (action.type === "delete_photo") {
    return deletePhoto(client, eventId, action.photoId);
  }
  const { fn, args } = call(eventId, action);
  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) return failure;
    const result = data?.result as string;
    if (result === "applied") {
      return action.type === "auto_print"
        ? autoPrintMessage(action.enabled, Number(data?.authorized ?? 0))
        : applied[action.type];
    }
    return messages[result] ?? failure;
  } catch {
    return failure;
  }
}

/**
 * Removes a photo from the gallery, then its files. The database answers with
 * the files to delete even when the photo was already gone, so a deletion that
 * failed halfway finishes on the next try.
 */
async function deletePhoto(
  client: SupabaseClient,
  eventId: string,
  photoId: string,
): Promise<string> {
  try {
    const { data, error } = await client.rpc("operator_delete_photo", {
      p_event_id: eventId,
      p_photo_id: photoId,
    });
    if (error) return failure;
    const result = data?.result as string;
    const paths = (data?.paths ?? []) as string[];

    if (
      paths.length &&
      (result === "applied" || result === "already_deleted")
    ) {
      const removed = await client.storage.from("photos").remove(paths);
      if (removed.error) return filesLeft;
    }
    return deletion[result] ?? failure;
  } catch {
    return failure;
  }
}
