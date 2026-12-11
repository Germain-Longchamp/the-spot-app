# Pipeline d'impression

Ce document décrit la **v1** (contrôle manuel par l'équipe). Stories : SCRUM-21 à 26, 31, 42.

## Vue d'ensemble

```
Téléphone invité ──► Supabase (photo + job PENDING)
                         ▲   │
        heartbeat, statut│   │ jobs autorisés (connexion sortante)
                         │   ▼
              Agent Node.js (PM2) ──► imprimante (via pilote / file système)
                         ▲
              Panneau opérateur (écran de l'équipe)
```

- L'agent tourne sur l'ordinateur branché à l'imprimante.
- Il ne s'expose pas sur le réseau : il interroge ou écoute Supabase, jamais l'inverse.
- Un opérateur est présent à l'ordinateur pendant l'événement (mitigation validée de la fragilité de l'agent local).

## Cycle de vie d'un job

Statuts : `PENDING → PRINTING → DONE / STUCK / FAILED`, plus `CANCELLED`

| De | Vers | Déclencheur |
|---|---|---|
| (création) | PENDING | L'invité demande une impression (SCRUM-21) |
| PENDING | PRINTING | L'agent prend le job (après autorisation de l'opérateur, voir ci-dessous) |
| PRINTING | DONE | L'impression se termine |
| PRINTING | FAILED | Erreur d'impression avec un motif |
| PRINTING | STUCK | Plus de signe de vie de l'agent depuis 60 s (`pg_cron`) |
| STUCK | PENDING | Réessai manuel par l'opérateur |
| STUCK | DONE | L'agent revient et confirme sa tentative, sans réessai entre-temps |
| FAILED | PENDING | Réessai manuel par l'opérateur |
| PENDING, STUCK, FAILED | CANCELLED | Annulation par l'opérateur (définitive) |

Interdit : toute transition depuis `DONE` ou `CANCELLED`, et l'annulation d'une impression déjà démarrée. Les transitions passent par une **fonction serveur unique et atomique** (`transition_print_job`). L'historique de chaque transition est conservé, avec l'heure du serveur, ainsi que les demandes refusées.

Chaque prise de job incrémente un numéro de tentative, que l'agent doit rappeler dans ses comptes rendus.

Cas à traiter explicitement :
- deux agents tentent de prendre le même job → un seul réussit (verrou) ;
- l'agent plante en plein `PRINTING` → le job passe en `STUCK` ; la photo est peut-être déjà sortie, l'opérateur décide du réessai ;
- réponse `DONE` tardive après un passage en `STUCK` → **acceptée** si le job est encore `STUCK` sur la même tentative : la photo est sortie, et un réessai l'imprimerait deux fois. Après un réessai, l'annonce est ignorée et tracée (décision de Germain, SCRUM-22).

## Contrôle manuel en v1

Pas de file automatisée. Règles :
- un seul job en `PRINTING` à la fois ;
- l'opérateur lance, réessaie ou annule un job ; il peut mettre toutes les impressions en pause ;
- chaque action opérateur est tracée.

L'opérateur valide chaque job : « Lancer » pose un horodatage d'autorisation, que l'agent exige avant de prendre le job (SCRUM-25). « Réessayer » relance directement, sans second geste.

### Impression automatique (SCRUM-71)

Le panneau opérateur propose deux modes, stockés dans `events.auto_print` :
- **Validation de chaque tirage** (par défaut) : le fonctionnement ci-dessus ;
- **Impression automatique** : un déclencheur sur `print_jobs` pose l'horodatage d'autorisation dès la création de la demande. L'agent prend les demandes une à une, dans l'ordre d'arrivée, sous le même verrou.

`set_auto_print` (réservée au serveur, après vérification du lien opérateur) change le mode et laisse une trace (`auto_print_on` / `auto_print_off`). Passer en automatique autorise les demandes déjà en attente ; repasser en validation garde les autorisations déjà données. La pause, la limite d'impressions, l'idempotence et le passage en `STUCK` restent identiques. Une demande autorisée reste annulable tant qu'elle n'a pas commencé.

Côté invité, une demande autorisée affiche « Dans la file d'impression » (ou sa place dans la file), jamais « En attente de validation ».

## Quota

- Le quota s'applique à **l'événement**, pas à l'invité : sans valeur renseignée, pas de limite
- Le décompte est **atomique** : il se fait sous verrou sur l'événement, deux invités simultanés ne le dépassent pas
- Une demande annulée rend son impression ; un échec reste compté, car le réessai réutilise la même demande
- Un changement de quota s'applique aux demandes suivantes, sans effet rétroactif (hypothèse)

## Idempotence

- Chaque demande d'impression porte une clé d'idempotence ; une contrainte d'unicité empêche deux jobs pour la même demande
- Un redémarrage de l'agent ne doit jamais provoquer deux impressions de la même photo

## Agent d'impression

Responsabilités (SCRUM-23) :
1. Récupérer les jobs autorisés
2. Verrouiller le job
3. Télécharger l'image via une URL signée
4. Préparer l'image (dimensions, marges, format du papier)
5. Appeler l'imprimante via `print(image, options)`
6. Mettre à jour le statut du job
7. Envoyer le heartbeat

Interface unique :

```ts
interface Printer {
  print(image: Buffer, options: PrintOptions): Promise<PrintResult>;
}
```

Deux implémentations : `SimulatedPrinter` (délai configurable, succès, échec, lenteur) et l'implémentation réelle pour le modèle choisi (SCRUM-26). **Seule cette interface change** entre le simulateur et le matériel.

Configuration : démarrage et redémarrage automatiques via PM2 (`apps/print-agent/ecosystem.config.cjs`), journal local avec rotation (`pm2-logrotate`), aucun secret dans le dépôt.

L'agent exige Node 22 : il plante au démarrage sous Node 20. Il interroge Supabase toutes les 2 s : c'est une connexion sortante uniquement. Trois règles protègent contre une double impression :
- après un redémarrage, l'agent ne reprend jamais seul un job commencé : celui-ci passe en `STUCK` et l'opérateur décide ;
- juste avant d'imprimer, l'agent vérifie que le job est toujours à lui sur la même tentative ; en cas de doute, il n'imprime pas ;
- le téléchargement est limité à 3 essais, pour rester sous le seuil de 60 s.

## Heartbeat et statut visible

- L'agent envoie un signal de vie toutes les 15 s, y compris pendant une impression ; l'heure du serveur fait foi (pas celle de l'ordinateur du salon)
- Le signal ne maintient que le job en cours de traitement, pour sa tentative : après un plantage, l'ancien job passe en `STUCK` même si l'agent redémarre aussitôt sous le même nom
- Au-delà de 60 s sans signal : agent « hors ligne » ; les jobs en `PRINTING` passent en `STUCK`
- L'indicateur d'état est **toujours visible** sur l'écran d'impression de l'invité et sur le panneau opérateur
- Il ne doit pas clignoter pour un retard bref : le seuil de 60 s tolère plusieurs signaux perdus, et un seul contrôle raté côté téléphone ne change rien
- Le téléphone interroge le statut toutes les 10 s. Après 3 échecs, il affiche qu'il ne peut pas vérifier l'imprimante
- Textes : « L'imprimante est connectée » / « L'imprimante n'est pas connectée pour le moment »
- Couleurs : teal pour en ligne, rouge pour hors ligne ou erreur

## Côté invité (SCRUM-31)

| Statut interne | Texte affiché (indicatif) |
|---|---|
| PENDING | En attente de validation par l'équipe |
| PRINTING | Impression en cours |
| DONE | Votre photo est prête, à récupérer près de l'imprimante |
| STUCK / FAILED | Un souci est survenu, rendez-vous auprès de l'équipe |

Aucun statut brut n'est jamais affiché. En v2, le texte de position deviendra « N photos avant la vôtre ».

## Fond et couleur du texte (SCRUM-85)

Réglés par événement dans `/admin`, onglet **Tirage** : fond **Blanc** (par défaut), **Crème** (#F6EEE3) ou **Image** ; texte **Framboise** (par défaut, le rendu d'avant : titre framboise, sous-titre gris), **Encre** (#2B1B20), **Bleu nuit** (#1F4E5F) ou **Blanc**. Une photo garde le fond et la couleur du moment de son envoi (comme son texte, SCRUM-79) : un changement ne vaut que pour les suivantes.

**Gabarit de l'image** : 1200 × 1800 px (10 × 15 cm à 300 ppp), portrait, JPG ou PNG, 10 Mo au plus. L'image couvre toute la page ; la photo (bords Polaroid compris) est posée par-dessus, la bande du texte en bas : le décor va dans les bords et le bas, le centre est caché. Une image d'un autre format est recadrée au centre, jamais déformée. Le navigateur de l'admin la ramène à 1200 × 1800 avant l'envoi ; le serveur la vérifie et la refait (sharp) avant de la ranger dans `photos/<événement>/frame-background/<uuid>.jpg` (un nouveau nom à chaque envoi : les photos déjà envoyées gardent la leur).

Droits : seul le serveur (clé de service, après la session admin) écrit l'image ; les invités de l'événement peuvent la lire (aperçu « Votre photo »), personne d'autre. L'agent la télécharge avec le job (`claim_print_job` renvoie `background`, `background_path`, `text_color`) et la garde en mémoire tant que le chemin ne change pas. Image illisible ou absente : fond blanc, l'impression n'est jamais bloquée. Un agent plus ancien ignore ces champs et imprime sur fond blanc.

## Ambiances (SCRUM-88)

Une **ambiance** est un style tout prêt : un fond, une couleur de texte, une police (décision de Germain du 2026-12-11, plutôt que trois réglages à composer). Bibliothèque : **Classique** (blanc, framboise, Inter), **Crème** (crème, framboise, Inter), **Solaire** (Dancing Script), **Aube** (Abril Fatface), **Crépuscule** (Dancing Script), **Riviera** (Inter), **Sauge** (texte encre, Courier Prime), **Nuit d'été** (Abril Fatface), **Cerise** (Dancing Script) — texte blanc pour les solaires sauf Sauge — et **Personnalisée** (l'image de l'événement, sa couleur, Inter ; seulement si l'admin a envoyé une image). La liste est dans `apps/web/lib/print/ambiances.ts` et dans la table `public.ambiances` (un test vérifie qu'elles sont identiques ; lisible par tous, écrite seulement par une migration).

Un événement a une ambiance par défaut (`events.frame_ambiance`, vide = son propre style, comme avant) et une liste d'ambiances proposées aux invités (`events.offered_ambiances`), réglées dans l'admin (SCRUM-90). Le téléphone envoie l'ambiance choisie (`register_photo`, 13ᵉ argument `p_frame_ambiance`) ; le déclencheur de la photo n'accepte que l'ambiance par défaut ou une ambiance proposée, sinon il prend l'ambiance par défaut. Il **remplit les colonnes de style de la photo** (fond, chemin de l'image, couleur, police) à partir de l'ambiance : l'agent et la page entière les lisent comme pour SCRUM-85, sans rien changer. La photo garde aussi `frame_ambiance`.

**Images.** Gabarit 1200 × 1800 px. Elles sont rangées dans le dépôt (`apps/web/public/ambiances/<id>.jpg`, avec une copie légère 400 × 600 `<id>-apercu.jpg` pour l'aperçu sur téléphone) et dans Storage (`photos/ambiances/<id>.jpg`) pour le tirage et la page : l'agent les télécharge et les garde en mémoire comme l'image d'un événement, **aucune mise à jour de l'agent n'est nécessaire**. Après l'ajout ou le changement d'une image : `cd apps/print-agent && npm run upload-ambiances` (avec le `.env` de l'agent ; remplace les fichiers déjà là).

## Imprimante réelle (SCRUM-26)

Testée le 2026-12-07 sur le Mac de Germain (macOS 14.8) : **DNP DS620** en **USB direct**, pilote DNP **5.2.7** (macOS 11 à 15, dnpphoto.eu). Nom CUPS : `Dai_Nippon_Printing_DP_DS620`.

**Impression.** `CupsPrinter` (`apps/print-agent/src/cups-printer.ts`) envoie la page composée par `lp -d <nom> -n 1 -o PageSize=dnp6x4 -o fit-to-page -o PrintRetry=False`, puis suit le travail avec `lpstat -W not-completed` jusqu'à sa fin. La page reste **debout** (`PRINT_PAGE_LANDSCAPE` absent) : le pilote la tourne lui-même, tirage vérifié (sens, bords, bande). Réglages du pilote laissés par défaut : brillant (choix de Germain, 2026-12-10), découpe normale, 300 dpi. **Sauf `PrintRetry`** (activé par défaut dans le pilote) : coupé à chaque envoi (SCRUM-76), pour que le pilote ne relance jamais un tirage de lui-même après une erreur ; seul « Réessayer » de l'équipe relance. Si l'imprimante tombe en erreur, est débranchée ou ne répond pas dans les 2 minutes, le travail est **annulé dans CUPS** (il ne doit pas sortir plus tard, après un « Réessayer ») et le job passe en `FAILED` avec le motif.

**État de l'imprimante**, lu à chaque signal de vie (15 s) et avant chaque prise de job, avec un délai court (8 s au plus, sinon « inconnu ») :

| Lecture | État | Phrase pour l'équipe |
|---|---|---|
| absente de `lpinfo --include-schemes usb -v` | `unplugged` | Imprimante débranchée ou éteinte |
| `printer-state-reasons` en `-error` (`lpoptions -p`) | `error` | Plus de papier, Papier coincé, Ruban épuisé, Trappe ouverte… |
| `printer-state=5` ou travaux refusés | `stopped` | Imprimante en pause sur l'ordinateur |
| lecture impossible | `unknown` | Ordinateur connecté, état de l'imprimante inconnu (n'empêche pas d'imprimer) |

Constaté sur le matériel : débrancher l'USB ou éteindre l'imprimante est vu en moins de 10 s, et le retour à « prête » aussi vite (quelques allers-retours pendant que la prise se fait). Le Mac ne distingue pas « éteinte » de « débranchée ». Une trappe ouverte au repos **ne remonte pas** : le pilote ne signale papier, ruban et trappe qu'en cours d'impression, où l'agent les traite.

L'état part avec le signal de vie (`record_agent_heartbeat` à 6 arguments ; la version à 4 reste pour un agent pas à jour) et se stocke dans `agent_heartbeats.printer_state` / `printer_reason`. `get_printer_status` n'est vrai que si un agent a parlé depuis moins de 60 s **et** que son imprimante est prête ou d'état inconnu ; le bouton « Lancer » suit la même règle. `get_printer_detail` (serveur seulement) donne la cause au panneau opérateur. Une imprimante hors service ne prend aucun job : il reste en file, intact.

**Débit mesuré** : 5 tirages depuis l'application, **12,2 s en moyenne** du feu vert au compte rendu (11,1 à 14,9 s), soit environ 5 tirages par minute. Chaque demande a donné exactement un tirage.
