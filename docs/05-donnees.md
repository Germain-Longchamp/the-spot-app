# Modèle de données — proposition à valider

Ce schéma est une **proposition de départ** déduite des stories. Il n'a pas été validé par Germain : à relire avant la première migration (SCRUM-14, 21, 22). Les noms sont en anglais.

## Tables

### `events`
| Colonne | Type | Remarque |
|---|---|---|
| id | uuid | clé primaire |
| name | text | ex. « Salon démo » |
| event_date | date | optionnelle |
| access_token | text | unique, aléatoire, non devinable |
| short_code | text | unique, saisissable en secours |
| status | enum `open` / `closed` | |
| gallery_enabled | boolean | l'événement a une galerie : l'invité peut publier (SCRUM-28) |
| gallery_visible | boolean | la galerie est ouverte : les invités peuvent la consulter |
| print_limit | int | quota d'impressions de l'événement ; vide = pas de limite |
| printing_paused | bool | pause globale par l'opérateur |
| created_at, closed_at | timestamptz | |

### `guests`
Identité anonyme d'un invité, rattachée à une session Supabase anonyme.
| Colonne | Type |
|---|---|
| id | uuid |
| event_id | uuid → events |
| auth_user_id | uuid (session anonyme) |
| created_at | timestamptz |

### `photos`
| Colonne | Type | Remarque |
|---|---|---|
| id | uuid | |
| event_id | uuid | |
| guest_id | uuid | |
| storage_path | text | image envoyée |
| thumb_path | text | vignette de galerie |
| frame_line1, frame_line2, frame_font | text | texte et police de la bande, gardés à l'envoi (SCRUM-79) ; ligne 1 vide : texte du cadre de l'événement, puis son nom ; effacés avec la photo |
| print_path, print_thumb_path | text | page entière (photo, cadre, bande) et sa vignette, fabriquées une fois par le serveur (`-print.jpg`, `-print-thumb.jpg` à côté de la photo) ; nulles pour les photos d'avant SCRUM-79 : la galerie et l'export prennent alors la photo |
| is_published | bool | **faux par défaut** |
| idempotency_key | text | unique par envoi |
| created_at | timestamptz | |

### `print_jobs`
| Colonne | Type | Remarque |
|---|---|---|
| id | uuid | |
| event_id, photo_id, guest_id | uuid | |
| status | enum `PENDING` / `PRINTING` / `DONE` / `STUCK` / `FAILED` / `CANCELLED` | |
| idempotency_key | text | unique par invité |
| authorized_at | timestamptz | autorisation de l'opérateur (hypothèse, voir `04-impression.md`) |
| attempt | int | numéro de la tentative, incrémenté à chaque prise |
| claimed_by | text | identifiant de l'agent qui a verrouillé le job |
| last_error | text | motif d'échec |
| last_activity_at | timestamptz | dernier signe de vie, base du passage en `STUCK` |
| created_at, started_at, finished_at | timestamptz | |

### `print_job_events`
Historique des transitions : `job_id`, `from_status`, `to_status`, `actor` (invité, agent, opérateur, système), `attempt`, `applied` (faux pour une demande refusée), `detail`, `created_at`.

### `agent_heartbeats`
`agent_id`, `event_id`, `last_seen_at` (heure du serveur).

### `operator_actions`
Journal des actions sensibles : suppression de photo, purge, lancement ou annulation de job, changement de réglage. Colonnes : `event_id`, `action`, `target_id`, `created_at`. Ne contient aucune photo ni donnée personnelle.

### `admin_actions` (SCRUM-49)
Trace de l'espace admin : `event_id`, `action` (`create_event`, `reset_operator_link`, `set_frame_title`, `export_photos`, `purge_event`, `set_frame_font`), `details` (compte rendu de la purge : nombre de photos, tirages, invités, fichiers), `admin_user_id` (compte Supabase, jamais l'email), `created_at`. Aucun accès client. `events.creation_key` rend la création idempotente (double appui, nouvel essai).

### Lectures de l'espace admin (SCRUM-74)
`admin_list_events(recherche, état, tri, page, taille)` : une page d'événements (25), avec le total, filtrée par nom (sans tenir compte de la casse) ou par code court exact, par état (`open`, `closed`, `purging`, `purged`), triée par date (défaut), nom ou dernière activité ; chaque ligne porte le nombre de photos, de tirages imprimés et la dernière activité. `admin_event_overview(id)` : photos (dont publiées), invités, tirages par statut, limite et impressions restantes, dernière activité, dernier signe de vie de l'agent et état de l'imprimante ; vide pour un événement inconnu. Uniquement des nombres et des dates, aucune photo ni donnée d'invité. Index ajoutés : `photos(event_id, created_at)`, `print_jobs(event_id, created_at)`, `events(created_at)`. Exécutables par le rôle service seulement ; RLS inchangée.

## Règles d'accès (RLS)

À écrire dans la même migration que chaque table. Principe :

| Acteur | Droits |
|---|---|
| Invité (session anonyme) | Lit l'événement de son token ; crée et lit **ses propres** photos et jobs ; lit les photos **publiées** de son événement si la galerie est visible ; aucun accès aux autres événements |
| Admin (compte email dont l'adresse confirmée est dans `ADMIN_EMAILS`) | Liste et crée les événements, remplace un lien opérateur, exporte les photos (SCRUM-33), lit la liste paginée et les chiffres d'un événement (SCRUM-74), via le serveur seulement (`admin_create_event`, `admin_reset_operator_link`, `admin_export_photos`, `admin_list_events`, `admin_event_overview`, réservées au rôle service) |
| Opérateur | Lit et agit sur son événement : jobs, photos, réglages, suppression (l'export est réservé aux admins) |
| Agent | Lit les jobs autorisés de son événement, met à jour leur statut, écrit son heartbeat ; ne lit jamais d'autres événements |
| Anonyme sans token | Aucun accès |

Points à faire relire par Germain : isolation entre événements, visibilité de la galerie, accès aux fichiers du Storage (URLs signées, durée de vie), droits de l'agent.

## Stockage

- Bucket privé ; accès par URL signée de courte durée
- Vignettes générées pour la galerie
- Hypothèse (question ouverte) : seule l'image compressée est conservée
- La suppression d'une photo supprime le fichier, les vignettes et l'enregistrement de façon cohérente

## Fonctions serveur (RPC) attendues

- `create_print_job` : vérifie le quota de l'événement et crée le job de façon atomique, avec la clé d'idempotence
- `transition_print_job` : seule voie de changement de statut, avec contrôle des transitions (rôle service uniquement)
- `claim_print_job` : verrouille un job pour un agent
- `mark_stuck_jobs` : appelée par `pg_cron` toutes les 10 s, passe en `STUCK` les jobs sans activité depuis 60 s
- `record_agent_heartbeat` : signal de vie de l'agent et de son job en cours (rôle service uniquement)
- `get_printer_status` : vrai si un agent de l'événement a donné signe de vie depuis moins de 60 s
- `delete_photo`, `purge_event` : suppressions cohérentes, avec trace

## Rétention

Événement accessible environ 6 mois après clôture, puis suppression. Purge manuelle en v1 depuis `/admin` (SCRUM-35), après export (SCRUM-33) : fichiers du stockage d'abord, puis les lignes ; `events.purge_started_at` marque une purge commencée (reprise possible), `events.purged_at` une purge terminée. Aucune collecte d'email ni de compte au salon.

Police du titre (SCRUM-72) : `events.frame_font` (liste fermée `inter`, `abril`, `dancing`, `courier` ; défaut `inter`), recopiée dans `print_jobs.frame_font` à la demande par le déclencheur `print_jobs_snapshot_frame` (vide sur les tirages plus anciens : Inter). Changée seulement par `admin_set_frame_font` (service_role), lue par l'invité via `join_event` et ses propres tirages, par l'agent via `claim_print_job`.
