"use client";

import { useState } from "react";
import {
  SettingError,
  SettingsSection,
  SettingsTab,
  useSettingFeedback,
} from "@/components/admin/settings-section";
import { GuestAccess } from "@/components/operator/guest-access";
import { Button } from "@/components/ui/button";
import { actionFailed, OperatorAction } from "@/lib/operator/actions";
import type { PanelSnapshot } from "@/lib/operator/panel";

type Act = (action: OperatorAction) => Promise<string>;

interface Props {
  snapshot: PanelSnapshot;
  disabled: boolean;
  onAction: Act;
}

/**
 * What is set once or twice a day, in titled sections like the admin's Tirage
 * tab (SCRUM-93): guests' access, gallery, print limit, closing.
 */
export function EventSettings({ snapshot, disabled, onAction }: Props) {
  return (
    <section aria-labelledby="settings-title" className="flex flex-col gap-4">
      <h2 id="settings-title" className="text-lg font-semibold">
        Paramètres
      </h2>

      <SettingsTab className="flex flex-col gap-4">
        <SettingsSection
          title="Accès des invités"
          hint="À afficher près du photobooth : les invités scannent le QR code ou tapent le code."
          testId="settings-access"
        >
          <GuestAccess
            eventName={snapshot.eventName}
            accessPath={snapshot.accessPath}
            shortCode={snapshot.shortCode}
            eventOpen={snapshot.eventOpen}
          />
        </SettingsSection>

        <SettingsSection
          title="Accès à la galerie"
          hint="Les photos que les invités choisissent de publier."
          testId="settings-gallery"
        >
          <GallerySetting snapshot={snapshot} disabled={disabled} onAction={onAction} />
        </SettingsSection>

        <SettingsSection
          title="Limite d'impressions"
          hint="Pour tout l'événement. Laissez vide pour ne pas limiter."
          testId="settings-limit"
        >
          <LimitSetting snapshot={snapshot} disabled={disabled} onAction={onAction} />
        </SettingsSection>

        <SettingsSection
          title="Événement"
          hint="Fermer l'événement arrête les entrées, les photos et les impressions."
          testId="settings-event"
        >
          <EventOpenSetting snapshot={snapshot} disabled={disabled} onAction={onAction} />
        </SettingsSection>
      </SettingsTab>
    </section>
  );
}

/** Runs an action and shows « Enregistré » by the section's title when it went through. */
function useSave(onAction: Act) {
  const { saved } = useSettingFeedback();
  return async (action: OperatorAction) => {
    const message = await onAction(action);
    if (!actionFailed(message)) saved();
  };
}

function GallerySetting({ snapshot, disabled, onAction }: Props) {
  const save = useSave(onAction);
  const { galleryEnabled: enabled, galleryVisible: visible } = snapshot;
  return (
    <>
      <p data-testid="gallery-state" className="text-sm">
        {!enabled
          ? "Pas de galerie : les invités ne peuvent pas publier."
          : visible
            ? "Galerie ouverte : les invités la voient."
            : "Galerie cachée : les invités peuvent publier, elle s'ouvrira plus tard."}
      </p>
      <div className="flex flex-wrap gap-2">
        {enabled && (
          <Button
            disabled={disabled}
            onClick={() => save({ type: "gallery", enabled: true, visible: !visible })}
          >
            {visible ? "Cacher la galerie" : "Ouvrir la galerie aux invités"}
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() =>
            save({ type: "gallery", enabled: !enabled, visible: enabled ? false : visible })
          }
        >
          {enabled ? "Désactiver la galerie" : "Activer la galerie"}
        </Button>
      </div>
    </>
  );
}

function LimitSetting({ snapshot, disabled, onAction }: Props) {
  const save = useSave(onAction);
  const [limit, setLimit] = useState(snapshot.printLimit === null ? "" : String(snapshot.printLimit));
  const [error, setError] = useState<string | null>(null);
  const used = snapshot.jobs.filter((job) => job.status !== "CANCELLED").length;

  function submit() {
    const text = limit.trim();
    if (text === "") {
      setError(null);
      void save({ type: "print_limit", limit: null });
      return;
    }
    const value = Number(text);
    if (!Number.isInteger(value) || value < 0) {
      setError("Indiquez un nombre entier, ou laissez vide pour ne pas limiter.");
      return;
    }
    setError(null);
    void save({ type: "print_limit", limit: value });
  }

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="print-limit" className="font-semibold">
          Nombre maximal d&apos;impressions
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="print-limit"
            inputMode="numeric"
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
            className="min-h-[52px] w-32 rounded-2xl border border-border bg-background px-4 text-base"
          />
          <Button disabled={disabled} onClick={submit}>
            Enregistrer la limite
          </Button>
        </div>
      </div>
      <SettingError text={error} />
      <p className="text-sm text-muted">
        {snapshot.printLimit === null
          ? `${used} ${used > 1 ? "demandes" : "demande"} pour l'instant, sans limite.`
          : `${used} ${used > 1 ? "demandes" : "demande"} sur ${snapshot.printLimit} pour l'instant.`}{" "}
        La limite vaut pour les prochaines demandes ; celles déjà faites ne changent pas.
      </p>
    </>
  );
}

function EventOpenSetting({ snapshot, disabled, onAction }: Props) {
  const save = useSave(onAction);
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <p className="text-sm">
        {snapshot.eventOpen
          ? "Ouvert : les invités peuvent entrer, envoyer des photos et imprimer."
          : "Fermé : plus personne ne peut entrer, envoyer de photo ni imprimer."}
      </p>
      {snapshot.eventOpen ? (
        confirming ? (
          <div
            role="alertdialog"
            aria-label="Confirmer la fermeture"
            className="flex flex-col gap-2 rounded-xl bg-accent-soft p-3"
          >
            <p className="text-sm">
              Fermer l&apos;événement ? Les invités ne pourront plus entrer, envoyer de photo ni
              imprimer. Vous pourrez le rouvrir.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={disabled}
                onClick={() => {
                  setConfirming(false);
                  void save({ type: "close" });
                }}
              >
                Fermer l&apos;événement
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Laisser ouvert
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => setConfirming(true)}
            className="self-start"
          >
            Fermer l&apos;événement…
          </Button>
        )
      ) : (
        <Button disabled={disabled} onClick={() => void save({ type: "reopen" })} className="self-start">
          Rouvrir l&apos;événement
        </Button>
      )}
    </>
  );
}
