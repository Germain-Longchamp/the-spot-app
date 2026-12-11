# UX et design

## Règles non négociables

1. **Le statut de l'agent d'impression est toujours visible** sur l'écran d'impression. Aucune panne silencieuse.
2. **Langage humain pour la file et les statuts** (« 2 photos avant la vôtre », jamais de statut brut).
3. Pas d'installation imposée : expérience « page web » rassurante.
4. Aucune collecte d'email ni de compte au salon.
5. Textes sans jargon, pour des invités néophytes sur téléphone.
6. Un parcours principal sans friction : scan, photo, impression.

Les deux premières règles sont les plus critiques.

## Direction visuelle (validée)

Claire, chaleureuse, tactile, aux couleurs de The Spot Memories. **Thème clair depuis la décision de Germain du 2026-11-08 (SCRUM-46)**, qui remplace le thème sombre de SCRUM-45 : la charte d'Alison Medici met le logo couleur sur fond clair.

| Usage | Couleur | Règle |
|---|---|---|
| Fond | Crème `#F6EEE3` | Relevé sur la charte (à confirmer par Alison) |
| Cartes, barres | Blanc `#FFFFFF` | Ombre douce pour les détacher du crème |
| Texte | `#2B1B20` | 14:1 sur le crème |
| Texte secondaire | `#6B585C` | 5,7:1 |
| Actions principales | Framboise `#AD354E` | Texte blanc dessus (6,2:1) |
| Décor | Pêche `#EC9A62` (et Pêche clair `#FBE6D6`) | **Jamais pour du texte sur fond clair** (2:1) ; texte foncé dessus |
| Contours des contrôles | `#968079` | 3:1 au moins |
| Succès, imprimante en ligne | Vert `#1F7A4D` | |
| Erreur, impression bloquée | Rouge `#B42318` | Toujours avec une icône et une phrase |

Typographie : Inter, embarquée dans l'application. Contraste WCAG AA vérifié par `e2e/brand-colors.spec.ts`.

## Parcours invité (SCRUM-46)

**Intro de première ouverture (SCRUM-82, maquette validée par Germain le 2026-12-11)** : à la première ouverture d'un événement sur un téléphone, avant l'accueil, un écran plein d'environ 4,5 s : flash blanc et logo complet qui rebondit au centre, puis le logo remonte et le nom de l'événement (date en surtitre, rien sans date) apparaît ; les trois étapes « Prenez une photo », « Imprimez-la », « Récupérez-la » arrivent une par une, un petit tirage sort de l'imprimante ; enfin « C'est parti » ouvre l'accueil. « Passer » en haut à droite dès 0,8 s. Une seule fois par événement et par téléphone (mémoire du navigateur, marquée dès l'affichage : un rechargement ouvre l'accueil ; sans stockage, l'intro peut revenir). Jamais sur un lien vers un autre écran (galerie, « Vos tirages »), ni après un lien invalide, un événement fermé ou un réseau coupé : elle suit une entrée réussie. Moins d'animations demandé : tout apparaît d'un seul fondu. Écrans peu hauts (320 × 568) : mise en page resserrée, même contenu.

Un écran par étape, une action principale par écran :

1. **Accueil** (maquette d'Alison, SCRUM-57, remplace SCRUM-51) : logo complet couleur à 120 px de haut (SCRUM-67, décision de Germain du 2026-11-16 : exception à la largeur minimale de la charte, pour que les actions passent en premier), date de l'événement en surtitre (rien sans date), nom de l'événement en titre framboise. « Prendre une photo » est la seule action (framboise plein, ligne d'aide « Avec l'appareil de votre téléphone ») : l'import est retiré (SCRUM-73, décision de Germain du 2026-12-09), texte d'accueil « Prenez une photo : on l'imprime pour vous. » **Impression en panne (SCRUM-70)** : juste sous l'action, une ligne discrète (13 px, gris, pastille rouge) seulement en cas de souci, jamais de pastille verte : « L'impression est momentanément indisponible. Vous pouvez quand même prendre vos photos. » (ordinateur d'impression muet ou imprimante en défaut) ou « Les impressions reprennent bientôt. » (pause de l'équipe) ; l'indisponibilité l'emporte. Lue toutes les 5 secondes tant que l'accueil est affiché et la page visible ; une lecture échouée ne change rien (dernier état connu). L'action reste utilisable et tient avec la ligne en 320 × 568. Dessous, un bandeau pêche clair résume les tirages (« 2 tirages dans la file » et la position du prochain ; « Votre photo est prête » ; souci en rouge) et ouvre « Vos tirages ». En bas, une seule entrée « Voir la galerie » avec le nombre de photos (« 24 photos partagées » ; galerie fermée : « Dévoilée plus tard · 2 de vos photos » ; sans galerie : « Vos photos »). « Comment ça marche » est retiré : les trois étapes vont sur la pancarte sous le QR code. Les trois blocs (action, bandeau, galerie) portent la même pastille d'icône : 44 px, coins de 14 px, icône de 24 px (`components/ui/icon-tile.tsx`, SCRUM-68) ; sa teinte suit le fond du bloc.
2. **Caméra** : plein écran, déclencheur rond, fermeture (croix) et bascule de caméra en icônes, éclair blanc à la prise.
3. **Aperçu** (« Votre photo ») : écran d'une hauteur exacte, sans défilement (SCRUM-52), allégé pour laisser la place au tirage (SCRUM-66, 75, puis SCRUM-78). En haut « Reprendre la photo » (icône d'appareil photo, rouvre la caméra sans rien envoyer) et, à droite, la pastille de l'imprimante sur une ligne (voir plus bas), sans titre ; au milieu le tirage, sur un fond grisé qui descend jusqu'en bas de l'écran : **plus de barre** (SCRUM-78), le tirage occupe toute la hauteur entre l'en-tête et la rangée d'actions, aussi grand que possible, entier. Toucher la photo l'ouvre en plein écran sur fond noir (zoom à deux doigts, double toucher, croix ou bouton retour pour revenir). **Texte du tirage (SCRUM-75)** : un crayon rond, blanc, avec une ombre (28 px dessinés, 44 px à toucher, « Modifier le texte du tirage » pour les lecteurs d'écran) ; toucher la bande fait de même. **Depuis SCRUM-83 (décision de Germain du 2026-12-11)**, le crayon est dans la bande, juste après la ligne de titre et centré sur elle, sans dépasser la largeur de la photo (l'icône a quitté la bande, SCRUM-84) : il suit la largeur réelle du titre, dans sa police, et se replace quand les polices arrivent. Titre trop long pour lui laisser la place : il revient sur la photo en bas à droite, juste au-dessus de la bande. Sous-titre vide (ou seulement des espaces) : « AJOUTEZ VOTRE TEXTE » à sa place, dans le style du sous-titre, en gris clair (#A8999C), ignoré des lecteurs d'écran, sur cet aperçu seulement (pas dans « Vos tirages », le plein écran, l'opérateur ou la galerie). Il n'est jamais envoyé ni imprimé : sans sous-titre, le tirage n'a que le titre, centré en hauteur dans la bande ; à l'écran, le titre est donc un peu plus haut que sur le tirage (écart accepté par Germain). Le panneau du texte (« Votre petit mot », « Deuxième ligne (facultative) », compteurs, « C'est bon ») s'ouvre par le bas à la place de la rangée d'actions, le tirage reste au-dessus et suit chaque frappe. **Titre figé (SCRUM-87, décision de Germain du 2026-12-11)** : si l'admin a désactivé « Les invités peuvent modifier le titre », le panneau montre le titre grisé avec un cadenas et « Choisi par l'organisateur », sans champ ; seule « Deuxième ligne (facultative) » se remplit (le curseur y va directement). Le serveur impose le titre de l'événement à toute nouvelle photo et à tout tirage demandé avec son propre texte, même depuis un écran ouvert avant le changement ; les photos déjà envoyées gardent leur texte. Le crayon n'existe que sur cet écran : ni sur le tirage imprimé, ni dans les miniatures, le plein écran ou l'admin. **Actions flottantes (SCRUM-78)**, sur le même fond gris que le tirage, sans bordure ni ombre de barre, une seule rangée au-dessus de la barre d'accueil de l'iPhone : à gauche l'icône galerie (masquée sous 360 px), « Galerie » et son interrupteur (« Ajouter à la galerie » pour les lecteurs d'écran, coché par défaut) ; à droite un rond blanc avec un marque-page et « Plus tard » dessous (« Garder pour plus tard » : envoie la photo sans demande d'impression ; pas d'horloge, qui se lirait comme un retardateur), puis la pastille framboise « Imprimer » avec son icône. Au-dessus de la rangée, le motif si l'impression est impossible. Après « Plus tard », la confirmation ajoute « Vous pourrez l'imprimer plus tard depuis vos photos. » **Filtres (SCRUM-86, décision de Germain du 2026-12-11)** : entre le tirage et la rangée d'actions, une rangée de vignettes de la photo de l'invité (44 px, nom dessous) : Aucun (par défaut), Noir & blanc, Sépia, Chaleureux, Vintage, Ciné. Un appui change l'aperçu du tirage, autant de fois qu'on veut ; la vignette choisie a un contour framboise et est annoncée « enfoncée » aux lecteurs d'écran. Sur un écran étroit, la rangée défile de côté, jamais la page. Chaque filtre est une matrice de couleurs calculée pixel par pixel sur le téléphone (même rendu sur tous les navigateurs) ; seule la photo est filtrée, au format d'envoi, et c'est elle qui part : le tirage, la page entière et la galerie sont filtrés, le cadre, le texte, le fond et le logo gardent leurs couleurs. Le nom du filtre n'est pas enregistré. « Imprimer » et « Plus tard » attendent le calcul (quelques dixièmes de seconde). Échec du calcul : « Le filtre n'a pas pu être appliqué : la photo partira sans filtre. ». Reprendre la photo remet « Aucun ». Dans `/admin`, onglet Tirage, l'interrupteur « Proposer les filtres aux invités » (activé par défaut) masque la rangée. **Ambiance (SCRUM-89, décision de Germain du 2026-12-11)** : quand l'événement propose d'autres ambiances que celle par défaut (SCRUM-90), le crayon s'appelle « Personnaliser le tirage » pour les lecteurs d'écran, et son panneau a en haut deux onglets, « Texte » (le panneau du texte, titre figé compris) et « Ambiance ». L'onglet Ambiance montre une rangée de vignettes au format du tirage (60 px, « Aa » dans la police et la couleur, nom dessous) qui défile de côté. La première est l'ambiance par défaut, sélectionnée à l'ouverture, puis les autres, dans l'ordre de la bibliothèque ; « Personnalisée » n'y est que si l'image de l'admin existe. Un appui change aussitôt l'aperçu au-dessus (fond léger, couleur, police), autant de fois qu'on veut ; la vignette choisie a un contour framboise et est annoncée « enfoncée ». Passer de Texte à Ambiance ferme le clavier, le texte écrit reste. Rien n'est obligatoire : sans choix, la photo part sans ambiance et le serveur prend celle par défaut ; un choix part avec la photo, et le serveur le vérifie (ambiance retirée entre-temps : celle par défaut). Avec une seule ambiance, le panneau est celui du texte, comme avant. Tient en 320 × 568 : tirage entier, vignettes et « C'est bon » visibles.

   **Pastille de l'imprimante côté invité (SCRUM-75)**, la même partout (« Votre photo », confirmation, « Vos tirages », visionneuse de la galerie) : icône d'imprimante, point de couleur et un ou deux mots, toujours sur une ligne. « Vérification… » (gris, pulse), « Prête » (vert), « Indisponible » (rouge : ordinateur d'impression muet ou imprimante en défaut), « En pause » (gris : pause de l'équipe ; l'indisponibilité l'emporte), « Non vérifiée » (rouge : trois lectures ratées, le réseau du téléphone, jamais « Indisponible » pour autant). Un appui ouvre la phrase entière dans une bulle sombre (« L'impression est momentanément indisponible. », « Les impressions reprennent bientôt. »…), refermée d'un nouvel appui, en touchant ailleurs ou seule après 4 s ; les lecteurs d'écran lisent la phrase entière. Lue toutes les 10 s. Le panneau opérateur garde sa phrase précise.
4. **Envoi** : anneau de progression, message rassurant ; jamais de retour possible pendant l'envoi.
5. **Confirmation** : coche animée, message, état de l'imprimante et suivi en étapes (envoyée, validation, impression, prête), puis « Prendre une autre photo » (ouvre la caméra) et « Retour à l'accueil » fixés en bas.

Composants : `components/guest/screen.tsx` (en-tête, contenu, barre du bas), `components/guest/print-steps.tsx`, `components/ui/switch.tsx`, `components/ui/icons.tsx`. Animations courtes (entrée d'écran, coche, éclair, pulsation) ; toutes coupées si le téléphone demande de réduire les animations.

## Principes pour les écrans

- Boutons grands, utilisables à une main, sur un téléphone en portrait
- Sur l'accueil, « Prendre une photo » est la seule action et tient sans défilement, jusqu'à 320 × 568 (SCRUM-57, SCRUM-73)
- Écran de chargement plutôt qu'un écran vide quand le réseau est lent
- Messages d'erreur : ce qui s'est passé, ce que l'invité peut faire, jamais de détail technique
- Boutons désactivés : toujours accompagnés d'une explication
- Lisibilité en forte lumière (reflets, salon) : à tester sur un vrai téléphone
- Contraste WCAG AA, vérifié par des tests automatiques

## Gestion des cas dégradés côté invité

| Situation | Comportement attendu |
|---|---|
| Caméra indisponible (accès refusé, déjà utilisée, navigateur d'application) | Message simple qui dit comment y remédier (réglages du site, Safari ou Chrome, fermer l'autre application), « Réessayer » et « Retour » ; pas d'import (SCRUM-73) |
| Navigateur intégré à une application qui bloque la caméra | Proposer d'ouvrir dans Safari ou Chrome |
| Réseau lent ou coupé pendant l'envoi | Progression visible, reprise automatique, bouton « Réessayer » en dernier recours |
| Quota de l'événement atteint | Bouton « Imprimer » désactivé avec explication |
| Imprimante hors ligne | Message clair, visible sur l'écran d'impression |
| Événement clôturé ou token invalide | Message neutre, aucune donnée affichée |
| Stockage navigateur bloqué (navigation privée) | L'appli reste utilisable, message simple |

## Textes (exemples de ton)

- Accueil : court, chaleureux, sans jargon
- Information sur les photos : usage (impression, galerie optionnelle), conservation d'environ 6 mois, aucun compte ni email demandé. Texte final à valider juridiquement avant la démo
- Erreurs : « Un souci est survenu, rendez-vous auprès de l'équipe » plutôt qu'un code
- Impression prête : « Votre photo est prête, à récupérer près de l'imprimante »

## Logo

Logo final livré par Alison Medici (charte v1.0, novembre 2026), intégré en SCRUM-37. Nom affiché : « The Spot Memories ».

- Fichiers : `apps/web/public/brand/` (versions blanches) ; favicon, icône SVG et icône iPhone 180 px dans `apps/web/app/`
- Composant unique : `components/ui/logo.tsx`. Il applique la charte : version blanche sur fond sombre, proportions du fichier, zone de protection (hauteur du « e » de « The »), et bascule sur la version plus simple sous la taille minimale (200 px complet, 120 px sans « memories », 16 px icône). Seule exception : l'accueil invité garde le logo complet à 120 px de haut (`belowCharterMinimum`, SCRUM-67), en attente de l'avis d'Alison
- Emplacements : accueil de l'événement et messages de fin (logo complet), panneau opérateur (sans « memories »), aperçu de la photo (icône). Aucun logo sur l'écran caméra
- Interdits (charte) : déformer, pivoter, recadrer, recolorer, ajouter un effet, poser sur un fond qui manque de contraste

## Espace admin (SCRUM-74)

Destiné à l'équipe, sur ordinateur d'abord (utilisable sur tablette et téléphone). Menu latéral (logo, « Événements », email du compte, « Se déconnecter ») ; sous 1024 px il se replie derrière un bouton menu.
- **Liste** (`/admin/evenements`, `/admin` y mène) : tableau de 25 événements par page, les plus récents d'abord (nom, date, état, photos, tirages, dernière activité ; sur petit écran, nom et état seulement). Recherche par nom ou code court, filtre par état (Ouverts, Fermés, Purge inachevée, Données supprimées), tri par date, nom ou activité. Recherche, filtre, tri et page sont dans l'adresse (`?q=…&etat=…&tri=…&page=…`) : retour arrière, rechargement et « Retour à la liste » ramènent la même vue. Liste vide : message d'accueil ; aucun résultat : « Effacer les filtres ».
- **Nouvel événement** : panneau latéral (nom, date facultative) ; après création, la fiche s'ouvre sur l'onglet Accès avec le lien opérateur, affiché une seule fois.
- **Fiche** (`/admin/evenements/<id>/<onglet>`) : nom, date, code court et badge d'état ; « Copier le lien invité » et « Afficher le QR code » à portée de main. Quatre onglets, chacun à sa propre adresse : **Vue d'ensemble** (photos dont galerie, invités, dernière activité, tirages imprimés / en attente / en échec / annulés, impressions restantes, dernier signe de vie de l'ordinateur d'impression, état de l'imprimante ; « — » si les chiffres ne se lisent pas), **Accès** (QR, lien, code de secours, nouveau lien opérateur avec confirmation), **Tirage** (texte, titre modifiable par les invités ou non, ambiance par défaut et ambiances proposées, filtres proposés ou non), **Données** (export, puis une zone « Action irréversible » pour la suppression). Événement purgé : date de la purge en lecture seule, sans onglet ni action. Adresse inconnue : « Événement introuvable » et « Retour à la liste ».

## Panneau opérateur

Écran de l'équipe, lisible d'un coup d'œil : liste des jobs avec photo et statut, bouton pour lancer l'impression suivante, pause globale, réessai ou annulation d'un job, indicateur d'état de l'agent toujours visible, accès aux réglages de l'événement et à l'export. Confirmation avant toute action irréversible.

Organisation depuis SCRUM-48 (décision de Germain du 2026-11-08) :

- **Barre collante** : état de l'imprimante, bandeaux « Impressions en pause » et « Événement fermé », onglets. Elle reste visible quelle que soit la vue et le défilement
- **Impressions** (vue par défaut) : compteurs, pause, puis les demandes regroupées — à vérifier, en impression, file d'attente numérotée dans l'ordre d'arrivée (« Prochaine à imprimer » en tête), historique replié
- **Galerie** : photos publiées, suppression après confirmation
- **Paramètres** : accès à la galerie, nombre maximal d'impressions, fermeture et réouverture de l'événement
- Un badge sur l'onglet « Impressions » compte les demandes en attente ou à vérifier ; il passe en rouge s'il y a un souci

## Socle visuel (SCRUM-36)

Toutes les couleurs vivent dans `apps/web/lib/ui/tokens.ts` : changer une valeur s'applique à toute l'application. Les anciennes couleurs provisoires (ambre, sarcelle) y sont listées comme interdites. Les composants de base sont dans `apps/web/components/ui/`, visibles sur `/dev/ui` en local.

## Galerie, seule entrée vers les photos (SCRUM-63)

Décision de Germain du 2026-11-11, après la passation d'Alison (`docs/design/alison-2026-11/`) : il n'y a plus deux entrées (« Galerie de l'événement » et « Mes photos », SCRUM-47) mais une seule, la Galerie.

- **Parcours** : l'invité prend une photo ; « Ajouter à la galerie de l'événement » est cochée par défaut ; il choisit « Imprimer » ou « Plus tard » (SCRUM-75, 78). La confirmation propose « Voir la galerie ».
- **Galerie** : galerie ouverte, toutes les photos partagées et toutes celles de l'invité ; galerie fermée, seulement les siennes, avec « La galerie sera disponible plus tard » ; événement sans galerie, l'entrée s'appelle « Vos photos ». Les photos de l'invité portent la pastille « Vous », et « Non partagée » si elles ne sont visibles que de lui. Données : vue `gallery_photos` (RLS des photos, `is_mine` sans exposer l'auteur).
- **Photo entière (SCRUM-79)** : la grille (vignettes au format 10 × 15, debout), la visionneuse, le téléchargement et le panneau opérateur montrent la page telle qu'imprimée, cadre et texte compris. Tant qu'elle n'est pas prête (quelques secondes après l'envoi), ou pour une photo d'avant, la photo seule s'affiche, sans message. « Vos tirages » garde son aperçu du tirage.
- **Ses propres photos** : elles s'ouvrent dans la même visionneuse que les autres (SCRUM-55, ci-dessous), avec leur état d'impression en pastille. « Imprimer » n'est proposé que pour une photo jamais imprimée ou dont la dernière demande a été annulée ; pas de réimpression.
- **Accueil** : le bandeau d'impression, sous les deux actions depuis SCRUM-57, ouvre « Vos tirages » (SCRUM-53). Mise à jour toutes les 5 secondes, dernier état connu si le réseau tombe.

## Vos tirages (SCRUM-53)

- Le bandeau de l'accueil ouvre la page « Vos tirages », une **file d'impression** (SCRUM-69, décision de Germain du 2026-11-16) : une carte par tirage récent, avec le tirage tel qu'il sortira en miniature (96 px de large : cadrage enregistré, cadre blanc, deux lignes de texte de la demande) puis son état et sa place dans la file. **Plus de page détail** ; le suivi en étapes revient sur la carte même (SCRUM-81, ci-dessous). Toucher la miniature affiche le tirage en plein écran (image complète, zoom à deux doigts) ; fermer ramène à la file. Photo sans zone de cadrage : centrée, comme l'agent. Photo introuvable : cadre et texte restent, la miniature n'ouvre rien.
- **D'un coup d'œil (SCRUM-81, maquette validée par Germain le 2026-12-10)** : à droite de chaque carte, un rond de 60 px dit où en est le tirage : son rang (« 4e » et « dans la file », fond rose pâle), « La suivante » (framboise plein), une imprimante framboise qui pulse pendant l'impression (immobile si le téléphone demande moins d'animations), une coche verte quand il est prêt, un « ! » rouge en cas de souci. Position non lue : pas de rond, pas de rang inventé. Sous la carte, une frise d'étapes Envoyée → Validée → Impression → Prête, remplie jusqu'à l'étape atteinte (verte une fois prête) ; sans « Validée » quand l'événement imprime automatiquement (SCRUM-71) ; pas de frise pour un souci. Titre et phrase de la carte restent. Les lecteurs d'écran lisent « 4e dans la file » et « Étape : validée ». Tient en 320 × 568.
- Ordre : prête, souci, en cours, puis la file dans son ordre d'arrivée. Résumé en tête (« 1 prêt · 2 en attente »).
- Position en langage humain : « 2 photos avant la vôtre », « C'est la prochaine ». Elle compte les demandes de l'événement en attente arrivées avant, validées ou non, comme la file numérotée du panneau opérateur. Le bandeau la reprend.
- Calculée par `guest_queue_positions` (security definer) : l'invité n'obtient que des nombres pour ses propres demandes.
- Position illisible : « En attente de validation par l'équipe ». Réseau coupé : dernier état connu, « Mise à jour impossible pour le moment ». Impressions en pause : « Les impressions reprennent bientôt » (hypothèse à confirmer).
- Pas de temps d'attente estimé en v1. La maquette d'Alison affiche aussi un grand rang (« 3e dans la file ») : non repris, la phrase dit la même chose.

## Galerie à jour toute seule (SCRUM-54)

- Plus de bouton « Actualiser » : la galerie relit ses photos toutes les 10 s tant que l'onglet est visible (pause onglet caché, relecture dès son retour). Hypothèse à confirmer face à Supabase Realtime (question ouverte n°10).
- Une photo ne bouge jamais sous le doigt : en haut de page, les nouvelles photos entrent directement ; plus bas, une pastille « 3 nouvelles photos » les annonce, et un appui remonte en haut pour les afficher. Revenir en haut seul a le même effet.
- Une photo supprimée par l'équipe disparaît à la relecture suivante. Réseau coupé : la grille reste, « Connexion perdue, nouvelle tentative… », reprise automatique.
- Maquette d'Alison (4-galerie) : retour « Accueil », titre « Galerie » en framboise et nombre de photos, grille 3 colonnes espacées de 6 px, coins de 8 px, pastille « Vous » blanche, bouton flottant « Prendre une photo » qui ouvre la caméra depuis l'accueil (`/e/<jeton>#photo`).
- « Vous » est calculé par la vue `gallery_photos` (SCRUM-63) : aucun identifiant d'invité n'arrive sur le téléphone.

## Galerie surprise (SCRUM-56)

- Galerie activée mais fermée : l'entrée de l'accueil reste (« Dévoilée plus tard · 2 de vos photos ») et ouvre la Galerie en mode surprise (maquette 6-galerie-surprise) : carte « La galerie est une surprise », « La galerie de [nom de l'événement] sera dévoilée plus tard. En attendant, vos photos sont bien gardées. », puis « Vos photos » avec leur nombre et la grille, et le bouton « Prendre une photo ».
- Seules les photos de l'invité reviennent de la base (RLS de la vue `gallery_photos`), partagées ou non (« Non partagée »).
- La page relit les réglages de galerie de l'événement toutes les 10 s : quand l'équipe ouvre la galerie, l'écran bascule sur la galerie complète, sans recharger.
- Aucune photo : « Vous n'avez pas encore de photo. » Réseau coupé : dernier état affiché.
- Galerie désactivée : pas d'écran surprise, la page s'appelle « Vos photos ».

## Photo en grand (SCRUM-55)

Maquette d'Alison (5-photo-en-grand), retouchée par la recette de Germain du 2026-11-12.

- Une seule visionneuse pour toutes les photos de la galerie, celles de l'invité comprises, dans l'ordre de la grille. Fond sombre (`foreground`, l'encre d'Alison), photo entière jamais recadrée, la vignette floue en attendant la photo complète.
- En haut : « Galerie » (bouton contour) à gauche, compteur « 7 / 24 » à droite. En bas : « Glissez pour voir les autres photos », puis les flèches « Photo précédente » et « Photo suivante » (absentes au bord), avec au centre l'action de la photo.
- Glisser (au moins 50 px, plus horizontal que vertical), les flèches ou le clavier (← →, Échap) changent de photo. Au bout des photos chargées, « suivante » charge la page d'après.
- L'adresse porte la photo (`?photo=…`) : le retour du téléphone ramène à la grille, à la même position. Une page rechargée avec une photo dans l'adresse montre la grille.
- Les nouvelles photos ne décalent ni la photo ni le compteur : elles attendent le retour à la grille. Une photo supprimée par l'équipe : « Cette photo n'est plus disponible. », puis la suivante au bout de 2 s.
- Photo de l'invité : pastilles « Vous », « Non partagée » si besoin, et l'état d'impression en langage humain (« En attente de validation », « Impression en cours », « Prête à récupérer »…) qui ouvre « Vos tirages » (`/e/<jeton>#tirages`). **Pas de suivi en étapes ici** (décision de Germain du 2026-11-12 : doublon avec « Vos tirages » et le bandeau de l'accueil).
- Photo de l'invité jamais imprimée (ou demande annulée) : « Imprimer » au centre, l'état de l'imprimante et, le cas échéant, le motif (pause, limite atteinte) juste au-dessus (règle UX n°1).
- Photo d'un autre invité : ni « Imprimer » ni état d'impression.
- « Télécharger » (SCRUM-59) : bouton blanc au centre, pour toutes les photos ; sur une photo de l'invité à imprimer, « Imprimer » passe au-dessus, sur toute la largeur. Sur un téléphone qui sait partager des fichiers, la feuille de partage s'ouvre avec la photo (« Enregistrer l'image »), préparée dès l'affichage pour s'ouvrir dans le geste, comme l'exige Safari ; sinon un lien signé d'une minute fait enregistrer le fichier `<événement>-<date>-<rang>.jpg` (rien sur l'invité). Feuille refermée : rien. Photo supprimée : « Cette photo n'est plus disponible. » Réseau coupé : « Téléchargement impossible pour le moment, réessayez. » Navigateur d'Instagram, Facebook… : « Si rien ne se passe, appuyez longuement sur la photo pour l'enregistrer. »
- Information au moment de partager (écran « Votre photo ») : quand l'invité active l'interrupteur, une bulle affiche « Les autres invités pourront la voir et l'enregistrer. » (galerie fermée : « Elle sera visible, et enregistrable, à l'ouverture de la galerie. ») pendant 4 s (SCRUM-66).

## Tirage façon Polaroid (SCRUM-65)

Décision de Germain du 2026-11-12 : un seul format en v1.

- Papier « 10 × 15 » (en pratique 4 × 6 pouces, 101,6 × 152,4 mm) en hauteur. Photo de 88 × 110 mm (4:5), centrée, à 6,8 mm du haut et des côtés, bande blanche de 35,6 mm en bas pour les textes (SCRUM-60, 61, 62). Agrandie par SCRUM-66 (Germain, 2026-11-13 ; avant : 80 × 100 mm). Pas de bord sous 6 mm : un papier décalé d'un millimètre se verrait. Les nombres sont dans `apps/web/lib/print/layout.ts`, copié dans l'agent (un test vérifie qu'ils sont identiques).
- Caméra : viseur toujours vertical en 4:5, le reste de l'écran noir, « Ce qui est dans le cadre sera imprimé ». La photo prise est exactement le cadre.
- Caméra : le cadre montre déjà le 4:5 du tirage, la photo est prise telle qu'affichée (SCRUM-65). Les photos importées avant SCRUM-73 gardent leur recadrage centré automatique.
- Aperçu (« Votre photo ») : la page blanche du tirage, la photo recadrée dans sa fenêtre, la bande du bas avec ses textes.
- **Bande du bas (SCRUM-60)**, d'après la maquette d'Alison (`2-personnaliser-cadre`, 248 px de large mis à l'échelle du papier) : ligne 1 framboise en gras (6,55 mm), ligne 2 facultative grise en capitales espacées (4,3 mm). Le texte part du bord gauche de la photo et peut prendre toute sa largeur, centré dans la hauteur de la bande. **Logo sur la photo (SCRUM-84, décision de Germain du 2026-12-11)** : l'icône The Spot en couleur (9 mm) n'est plus dans la bande mais en haut à droite de la photo, à 3 mm de ses bords haut et droit, par-dessus la photo, sans choix de couleur pour le moment ; même place sur le tirage, la page entière (galerie, « Vos tirages », opérateur, export) et tous les aperçus. Les pages entières faites avant restent comme elles étaient. Ligne 1 = texte du cadre réglé par l'équipe dans `/admin` (30 caractères au plus, aperçu du tirage en direct ; vide : le nom de l'événement, SCRUM-62), ligne 2 libre. **L'invité écrit son texte (SCRUM-61)** : sur « Votre photo », une ligne « ✎ Camille & Hugo · Modifier » ouvre, à la place de la barre, deux champs de 30 caractères (« Votre petit mot », prérempli avec le texte du cadre ; « Deuxième ligne (facultative) »), avec compteurs et l'aide « Il vous aidera aussi à reconnaître votre tirage à l'imprimante. » ; le tirage au-dessus suit chaque frappe ; « C'est bon » ramène la barre. Emojis retirés en tapant. Ligne 1 vidée : le texte du cadre. Le texte figure sur le tirage en miniature de « Vos tirages » (SCRUM-69) et dans le panneau de l'équipe, qui le lit avant de lancer l'impression ; il part avec la photo si l'équipe la retire. Un tirage garde le texte du moment de sa demande : un changement ne vaut que pour les suivants. Texte trop long : réduit jusqu'à 4,5 mm (ligne 1), puis coupé avec « … » ; emojis et caractères de contrôle retirés. Police Inter (licence OFL) embarquée dans l'agent et dessinée en tracés : le tirage ne dépend pas des polices du Mac. **Police du titre (SCRUM-72)** : sous le texte du cadre dans `/admin`, « Police du titre » propose quatre cartes montrant le titre dans chaque police (Inter · Moderne, Abril Fatface · Affiche, Dancing Script · Manuscrite, Courier Prime · Machine à écrire) ; un appui l'enregistre aussitôt (« Police enregistrée : …, sur les prochains tirages. »), l'aperçu du tirage suit. Taille propre à chaque police pour un rendu équivalent (×1,1 Abril et Courier, ×1,4 Dancing Script). Les aperçus invité (« Votre photo », « Vos tirages », plein écran) montrent la police du tirage ; le sous-titre reste en Inter capitales. **Fond et couleur du texte (SCRUM-85)** : sous la police, « Fond du tirage » (cartes Blanc, Crème, Image avec une vignette ; « Choisir une image », puis « Remplacer l'image ») et « Couleur du texte » (pastilles Framboise, Encre, Bleu nuit, Blanc), enregistrés dès l'appui comme la police, l'aperçu suit. Contraste sous 4,5:1 sur un fond uni : « Peu lisible sur ce fond : choisissez une couleur plus contrastée. », sans bloquer ; sur une image : « Vérifiez sur l'aperçu que le texte reste lisible sur votre image. » Fichier refusé (pas JPG/PNG, plus de 10 Mo, illisible) : message, rien n'est enregistré ; envoi coupé : message et « Réessayer ». L'aide « Ajoutez votre texte » garde son gris sur tous les fonds. Les aperçus invité montrent le fond et la couleur de l'événement. **Ambiances (SCRUM-90, décision de Germain du 2026-12-11)** : la police, le fond et la couleur du texte ne se règlent plus un par un. Dans l'onglet Tirage, sous le titre figé ou non : « Ambiance par défaut » (dix vignettes au format du tirage, « Aa » dans la police et la couleur de chaque ambiance, un seul choix : le tirage de l'invité qui ne choisit rien) puis « Ambiances proposées aux invités » (mêmes vignettes, cochables, raccourcis « Tout cocher » et « Aucune » ; l'ambiance par défaut est toujours cochée, grisée, « par défaut »). Chaque changement est enregistré aussitôt, tracé, avec son message sous le bloc ; session expirée ou réseau coupé : message, le choix revient. **Personnalisée** : tant qu'aucune image n'est envoyée, sa vignette est « Votre image » (un « + ») et ouvre le choix du fichier (contrôles de SCRUM-85) ; l'image devient alors l'ambiance par défaut. Ensuite « Remplacer votre image » change l'image sans toucher à l'ambiance par défaut ; les photos déjà envoyées gardent la leur. La couleur du texte est choisie par le serveur, blanc ou encre, selon le contraste avec le bas de l'image (là où est le texte), en Inter. Un nouvel événement est en Classique sans autre ambiance proposée ; les événements existants ont été repris (blanc → Classique, crème → Crème, image → Personnalisée).
- La photo stockée reste entière ; la zone gardée (relative, x, y, largeur, hauteur) est enregistrée avec elle et vérifiée par le serveur. L'agent la découpe, la pose sur la page blanche et l'imprime. Une page impossible à composer passe en souci pour l'équipe : jamais de tirage sans cadre.
- Galerie, vue en grand et téléchargement : la photo entière, sans cadre.
- Photo trop petite : imprimée quand même, sans avertissement (on verra selon les retours). Couleurs : à ajuster après les tirages tests.
