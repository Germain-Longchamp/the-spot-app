# Décisions et questions ouvertes

## Décisions validées

| Sujet | Décision |
|---|---|
| QR code | Un QR par événement (token dans l'URL), code court saisissable en secours |
| Compte au mariage (v2) | Optionnel, sans email obligatoire |
| Quota d'impressions | Par événement, pas par invité ; sans valeur renseignée, pas de limite |
| Quota et échecs | Un échec reste compté, une annulation rend l'impression |
| Accès opérateur | Lien secret, seul le hash est stocké |
| Validation des impressions | L'opérateur lance chaque job ; « Réessayer » relance directement |
| Session de l'invité (2026-12-19, après le test grandeur nature du 18/12) | Plus de cookie pour l'invité : sa session anonyme est gardée par la page (mémoire) et copiée dans le stockage local du navigateur pour un rechargement ou un second scan. Le 18/12, sur iPhone (Safari et une fois Chrome), la session en cookie disparaissait quelques secondes après l'entrée : requêtes refusées, « Non vérifiée », photos impossibles. Cookies ou stockage bloqués (navigation privée stricte) : l'invité entre quand même, pour la durée de sa visite. Si la session se termine malgré tout, la page rentre aussitôt avec une nouvelle (l'invité peut perdre « Vos tirages »). L'admin garde sa session en cookie, lue par le serveur |
| Import de photo (SCRUM-92, revient sur SCRUM-73) | De retour en option par événement (Germain, 2026-12-17, après discussion avec ses clients : nécessaire pour les mariages). Désactivé par défaut, événements existants compris ; activé depuis l'admin (onglet Tirage, section Photo), action tracée. Côté invité, un lien texte discret sous « Prendre une photo », jamais un bouton de même poids ; aussi sous « Réessayer » quand la caméra est indisponible (hypothèse prise). Le réglage ne fait qu'afficher le lien : pas de contrôle serveur de l'origine de la photo (comme SCRUM-73) |
| Import de photo (SCRUM-73, remplacé par SCRUM-92) | Retiré (Germain, 2026-12-09) : l'invité ne peut que prendre une photo avec la caméra de l'application ; les tirages sont des souvenirs de l'événement. Pas de solution de secours si la caméra est indisponible (aucun cas rencontré aux essais) : message et « Réessayer ». Photos importées avant : conservées. Contrôle serveur de l'origine de la photo hors périmètre |
| Impression automatique (SCRUM-71) | Au choix de l'opérateur, dans son panneau : « Validation de chaque tirage » (par défaut pour un nouvel événement) ou « Impression automatique », où chaque demande reçoit le feu vert dès sa création. Les photos partent alors sans être vues : risque accepté par Germain (2026-12-07). Verrou, ordre d'arrivée, pause, limite et STUCK inchangés ; une demande reste annulable tant qu'elle n'a pas commencé |
| Galerie | Suppression d'une photo par un administrateur, pas de modération préalable |
| Export | Zip simple, un dossier par événement, tous les admins peuvent exporter |
| Clôture | Seul l'Owner clôture |
| Rétention | Environ 6 mois après clôture, suppression manuelle d'abord |
| Purge (SCRUM-35) | Bouton dans `/admin`, événement fermé seulement, rappel d'export puis saisie du nom exact de l'événement. Photos, tirages, invités et réglages supprimés ; reste une ligne « Événement purgé » sans nom ni lien valide (ancien QR → message neutre) et la trace dans `admin_actions` avec le compte rendu. Une fois la purge commencée, l'événement ne se rouvre plus (Germain, 2026-12-06) |
| Information des invités (SCRUM-34) | Simple information, sans case à cocher : message court une fois par téléphone sous les actions de l'accueil, lien « À propos de vos données » toujours en bas, page `/vos-donnees` datée. Service proposé par « The Spot Memories » ; contact à ajouter plus tard ; données hébergées en Europe (Irlande) (Germain, 2026-12-06) |
| Installation | Pas d'installation imposée ; expérience « page web » rassurante |
| Stack | Next.js 14, Supabase (auth anonyme, Postgres + RLS, Storage, Realtime), agent Node.js sous PM2 |
| Impression | Agent local sur l'ordinateur branché à l'imprimante, connexion sortante uniquement |
| STUCK | Implémenté dès le départ avec le heartbeat (seuil 60 s via `pg_cron`, sans fonction Edge) |
| DONE tardif | Accepté après `STUCK` si la tentative est la même et sans réessai ; sinon ignoré et tracé |
| Mitigation v1 | Une personne est présente à l'ordinateur du salon pendant l'événement |
| Ordre de construction | Pipeline d'impression avant l'interface |
| Direction visuelle | Thème clair (Germain, 2026-11-08, SCRUM-46, remplace le thème sombre du 2026-11-06) : fond crème, cartes blanches, Framboise pour les actions, Pêche en décor, logo couleur, police Inter ; parcours invité en écrans par étape |
| Nom affiché | « The Spot Memories » (2026-11-06) |
| Galerie : deux réglages | `gallery_enabled` : l'événement a une galerie, l'invité peut publier ; `gallery_visible` : la galerie est ouverte et consultable. Une photo publiée galerie fermée apparaît à l'ouverture (SCRUM-28, à confirmer par Germain) |
| Une seule entrée « Galerie » | Plus de « Mes photos » : la Galerie montre les photos partagées (galerie ouverte) et toutes celles de l'invité ; une photo non partagée n'est visible que de son auteur, marquée « Non partagée ». Case « Ajouter à la galerie » **cochée par défaut**, décochable (Germain, 2026-11-11, SCRUM-63) |
| Photo en grand | Une seule visionneuse pour toutes les photos ; sur les photos de l'invité, l'état d'impression en pastille vers « Vos tirages », sans suivi en étapes ; le retour du téléphone ramène à la grille (Germain, 2026-11-12, SCRUM-55) |
| Format des tirages | Toujours du 10 × 15, jamais de 5 × 15 ni d'autre découpe (Germain, 2026-11-12) |
| Imprimante (SCRUM-26) | DNP DS620 reçue et testée le 2026-12-07 : USB direct, pilote DNP 5.2.7, CUPS, page debout, environ 12 s par tirage. L'équipe voit la cause d'une indisponibilité (débranchée ou éteinte, erreur, pause), l'invité « L'impression est momentanément indisponible » |
| Mise en page des tirages (v1) | Un seul format, façon Polaroid : 10 × 15 en hauteur, bords blancs de 1 cm en haut et sur les côtés, photo 8 × 10 cm (4:5, verticale), bande blanche de 4 cm en bas (vide en v1, textes plus tard). Recadrer pour remplir, viseur toujours vertical ; moins adapté aux photos de groupe, d'autres formats plus tard (Germain, 2026-11-12, SCRUM-65). **Agrandie le 2026-11-13 (SCRUM-66)** : photo de 88 × 110 mm, bords de 6,8 mm en haut et sur les côtés, bande de 35,6 mm. **Bande (SCRUM-60)** : maquette d'Alison mise à l'échelle, ligne 1 = texte du cadre de l'événement réglé dans `/admin` (par défaut son nom, SCRUM-62 ; réservé à l'admin, pas au panneau opérateur ; 30 caractères ; figé à la demande d'impression), police Inter embarquée dans l'agent. **Police du titre (SCRUM-72, Germain 2026-12-07)** : au choix de l'admin dans `/admin`, parmi Inter (par défaut), Abril Fatface, Dancing Script et Courier Prime (licence OFL) ; figée à la demande d'impression comme le texte ; sous-titre toujours en Inter capitales |
| Enregistrer les photos de la galerie | Oui : tout invité peut télécharger les photos de la galerie ouverte (Germain, 2026-11-11, SCRUM-59) |
| Suppression d'une photo (équipe) | Depuis le panneau opérateur, après confirmation : la photo quitte la galerie de tous, ses fichiers sont effacés, l'enregistrement reste (historique des impressions) et l'action est tracée. Refusée tant qu'une impression de la photo est en attente ou à vérifier (SCRUM-30, à confirmer par Germain) |
| Réglages pendant le salon | Depuis le panneau opérateur : galerie (activée, ouverte), limite d'impressions (vide = sans limite, vaut pour les prochaines demandes seulement), fermeture de l'événement avec confirmation, réversible tant que rien n'est purgé. Chaque changement est tracé (SCRUM-32, à confirmer par Germain) |
| Journal des erreurs | Sans service tiers : table `app_errors` dans Supabase (téléphones via `log_app_error`, limité à 20/min par téléphone et 300/min au total ; agent avec la clé serveur), lue avec `apps/web/scripts/recent-errors.mjs` ou le tableau de bord Supabase. L'agent écrit aussi un journal JSON local avec rotation (5 Mo × 5) et garde ses erreurs hors réseau. Liens secrets et identifiants masqués (SCRUM-41, à confirmer par Germain : service tiers et durée de conservation) |
| Papier et Mac du salon | Tirages **brillants** (réglage par défaut du pilote) ; le Mac du salon est celui de Germain, mais le programme doit pouvoir passer sur un autre Mac (tutoriel pas à pas, `.env` transmis par AirDrop ou clé USB seulement) (Germain, 2026-12-10) |
| Pas de nouvel essai automatique de CUPS | `PrintRetry` coupé sur la file de la DS620 : après une erreur, seul « Réessayer » de l'équipe relance un tirage, jamais CUPS de lui-même (Germain, 2026-12-10, SCRUM-76) |
| Photo entière partout (SCRUM-79) | Chaque photo garde le texte et la police de son tirage, imprimée ou non. Le serveur fabrique **une fois, à l'envoi**, la page entière (photo, cadre, bande) avec le code de l'agent d'impression : galerie, téléchargement, panneau opérateur et export la montrent. L'export ne contient **que** ces pages ; les photos d'avant gardent leur fichier seul. Un tirage demandé plus tard reprend le texte et la police de la photo (Germain, 2026-12-10) |
| Choix de l'événement servi par l'agent | **Étape 1 (SCRUM-76)** : au lancement de `scripts/salon/start.sh`, la liste des événements ouverts s'affiche et on choisit celui à imprimer, sans modifier `.env` à la main. **Étape 2, « postes d'impression » (validée, SCRUM-77)** : chaque agent (Mac, plus tard Raspberry Pi) devient un poste avec sa fiche dans l'admin (connecté ou non, état de l'imprimante) ; l'admin assigne un poste à un événement depuis la fiche de l'événement, l'agent bascule seul en quelques secondes (le tirage en cours se termine, les demandes de l'ancien événement restent en file). Le poste ne détient plus la clé serveur Supabase mais un jeton de poste, généré une fois par l'admin (seul son hash en base), révocable, qui ne donne accès qu'aux tirages de l'événement assigné. v1 : un poste sert un seul événement, un événement a un seul poste. Plus tard : choix du poste à la création de l'événement, Raspberry Pi livré avec son jeton (Germain, 2026-12-10) |
| Jira | Backlog dans le projet SCRUM, version « v1 Salon », type Story |

## Questions ouvertes

| # | Question | Story concernée | Qui répond |
|---|---|---|---|
| 1 | Consommables et coût par tirage. Brillant et Mac du salon tranchés le 2026-12-10 | SCRUM-26, 42 | Germain |
| 6 | Un invité peut-il retirer lui-même ses photos de la galerie, ou partager après coup une photo gardée pour lui ? (L'enregistrement est tranché, voir plus haut.) | SCRUM-28, 29, 63 | Germain |
| 7 | Photo originale conservée, ou seulement l'image compressée ; dimensions cibles | SCRUM-17, 18, 20 | Germain, selon le format d'impression |
| 8 | Création de l'événement de démo par script (sans écran) | SCRUM-14 | Germain |
| 9 | Galerie cachée par défaut jusqu'à libération par l'organisateur | SCRUM-14, 32 | Germain |
| 10 | Galerie à jour toute seule (SCRUM-54, sans bouton « Actualiser ») : interrogation toutes les 10 s, onglet visible seulement, plutôt que Supabase Realtime. Hypothèse en place, à confirmer | SCRUM-29, 54 | Germain |
| 11 | La fermeture d'un événement est-elle réversible avant purge ? (en place : oui, jusqu'au début de la purge) | SCRUM-32 | Germain |
| 12 | L'export contient-il aussi les photos non publiées ? Format des noms de fichiers ? Hypothèses en place (SCRUM-33, à confirmer) : toutes les photos envoyées sauf supprimées ; `001-14h32m05.jpg` (ordre d'arrivée, heure de Paris) dans un dossier `nom-evenement-date` | SCRUM-33 | Germain |
| 14 | Texte d'information (`/vos-donnees`, SCRUM-34) à faire valider juridiquement avant la démo ; contact à ajouter | SCRUM-34 | Germain, avis juridique |
| 15 | Web app sans installation vs support PWA (manifeste seul ou rien) | SCRUM-39 | Germain |
| 16 | Hébergement de l'application web | SCRUM-39 | Germain |
| 17 | Service de suivi d'erreurs, durée de conservation des journaux | SCRUM-41 | Germain |
| 18 | Cible de charge (200 visiteurs sur la journée, pic d'environ 50 simultanés) et seuils acceptables | SCRUM-43 | Germain |
| 19 | Ajustement attendu pour la boucle du S du logo, fichier source disponible | SCRUM-37 | Germain |
| 20 | Contraste cible (WCAG AA) à vérifier en forte lumière | SCRUM-36 | Germain |

## Tensions à surveiller

- Le brief cite 200 personnes au salon alors que les décisions de design visaient environ 50 utilisateurs simultanés. À trancher avant le test de charge (question 18).
- Le brief écarte l'installation obligatoire alors que la stack mentionne le support PWA (question 15).
- Aucun matériel testé à ce jour : tant que le spike d'impression sur la vraie imprimante n'est pas fait, le pipeline reste validé uniquement avec l'imprimante simulée.

## Hors périmètre actuel (v2)

Estimation du temps d'attente, numéro unique sur la photo ou le cadre, comptes utilisateurs, rejoindre par code, gestion de plusieurs administrateurs, rétention automatique, écran « TV près de l'imprimante ».

**Piste « boîtier d'impression » (après le salon, Germain, 2026-11-12)** : remplacer le Mac par un Raspberry Pi branché en USB à l'imprimante, préconfiguré (« on l'allume, l'imprimante apparaît connectée »). L'agent (Node.js, connexion sortante seulement) et CUPS tournent tels quels sous Linux ; le pilote viendrait de Gutenprint (prise en charge de la DS620 et retour d'état à vérifier en premier). À prévoir : connexion 4G/5G dédiée, stockage résistant aux coupures, rattachement à un événement sans clavier, mises à jour à distance sans port entrant, clé limitée à l'agent à la place de la clé serveur. Premier pas : un essai d'une demi-journée Pi + Gutenprint + DS620.
