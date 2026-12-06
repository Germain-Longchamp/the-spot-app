import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";
import { PHOTO_INFO_OWNER, PHOTO_INFO_VERSION, eventPathFrom } from "@/lib/guest/photo-info";

export const metadata: Metadata = {
  title: "Vos photos et vos données · The Spot Memories",
};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/**
 * What happens to a guest's photos, in plain words (SCRUM-34). Reachable
 * without an event: it reads the same for everybody. Draft, to be checked by
 * a lawyer before the salon.
 */
export default function PhotoInfoPage({
  searchParams,
}: {
  searchParams: { evenement?: string | string[] };
}) {
  const token = typeof searchParams.evenement === "string" ? searchParams.evenement : null;
  const back = eventPathFrom(token);

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col gap-6 px-4 pb-10 pt-4">
      <div className="flex items-center justify-between gap-3">
        {back ? (
          <Link href={back} className="-ml-2 flex min-h-11 items-center gap-1 px-2 font-semibold">
            <ArrowLeftIcon size={20} />
            Retour à l&apos;événement
          </Link>
        ) : (
          <span />
        )}
        <Logo variant="short" width={120} />
      </div>

      <h1 className="text-[1.75rem] font-bold leading-tight text-accent">Vos photos et vos données</h1>

      <Part title="En bref">
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>Vos photos servent à l&apos;impression et, si vous le choisissez, à la galerie de l&apos;événement.</li>
          <li>Elles sont gardées environ 6 mois après l&apos;événement, puis effacées.</li>
          <li>Nous ne vous demandons ni compte, ni email, ni nom.</li>
        </ul>
      </Part>

      <Part title="Ce que nous faisons de vos photos">
        <p>
          <strong>L&apos;impression.</strong> Quand vous demandez un tirage, l&apos;équipe sur place
          voit la photo pour la lancer à l&apos;imprimante.
        </p>
        <p>
          <strong>La galerie.</strong> Seulement si vous laissez cochée « Ajouter à la galerie » :
          les autres invités de l&apos;événement peuvent alors voir et enregistrer la photo. Sinon, elle
          n&apos;apparaît pas dans la galerie. L&apos;équipe peut retirer une photo de la galerie.
        </p>
        <p>
          <strong>Après l&apos;événement.</strong> L&apos;organisateur de l&apos;événement peut recevoir
          l&apos;ensemble des photos envoyées, en souvenir.
        </p>
      </Part>

      <Part title="Combien de temps">
        <p>
          Les photos et tout ce qui concerne l&apos;événement sont gardés environ 6 mois après sa
          fin, puis effacés définitivement.
        </p>
      </Part>

      <Part title="Ce que nous gardons sur vous">
        <p>
          Rien qui vous identifie : pas de nom, pas d&apos;email, pas de numéro de téléphone. Votre
          téléphone garde seulement un identifiant anonyme, pour retrouver vos photos et vos
          tirages quand vous revenez sur la page.
        </p>
      </Part>

      <Part title="Où sont vos photos">
        <p>Elles sont stockées en Europe (Irlande), chez notre hébergeur.</p>
      </Part>

      <Part title="Une question, une photo à retirer">
        <p>Adressez-vous à l&apos;équipe sur place, qui peut retirer une photo de la galerie.</p>
      </Part>

      <p className="text-sm text-muted">
        Service proposé par {PHOTO_INFO_OWNER}. Version du {PHOTO_INFO_VERSION}.
      </p>
    </main>
  );
}
