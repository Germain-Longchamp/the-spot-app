import Link from "next/link";
import { adminButtonClass } from "@/components/admin/ui/button";

/** An unknown or malformed address of a sheet, or a read that failed. */
export function EventNotFound({ base, failed = false }: { base: string; failed?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-6">
      <h1 className="text-xl font-semibold">{failed ? "Lecture impossible" : "Événement introuvable"}</h1>
      <p className="text-sm text-muted">
        {failed
          ? "L'événement ne peut pas être lu pour le moment. Rechargez la page dans un instant."
          : "Cette adresse ne correspond à aucun événement."}
      </p>
      <Link href={`${base}/evenements`} className={adminButtonClass("secondary")}>
        Retour à la liste
      </Link>
    </div>
  );
}
