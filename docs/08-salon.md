# Le Mac du salon (SCRUM-42)

Préparé et testé le 2026-12-07 sur le Mac de Germain (MacBook, macOS 14.8), branché en USB à la DNP DS620. Une personne reste à l'ordinateur pendant l'événement : c'est la sécurité retenue pour la v1.

## Installation, une fois

1. Installer le pilote DNP 5.2.7 et ajouter la DS620 dans Réglages Système → Imprimantes (voir `04-impression.md`).
2. Installer Node.js 22 (nodejs.org, version LTS).
3. Copier `apps/print-agent/.env.example` vers `apps/print-agent/.env` et le remplir : Supabase, `EVENT_ID` de l'événement, `PRINTER_NAME=Dai_Nippon_Printing_DP_DS620`.
4. Lancer `scripts/salon/install-mac.sh`. Il compile l'agent, installe PM2, lance l'agent, règle la rotation des journaux (5 × 5 Mo), et peut être relancé sans risque.
5. Taper les trois commandes qu'il affiche à la fin, qui demandent le mot de passe du Mac :
   - `sudo … pm2 startup launchd …` : l'agent repart au démarrage du Mac ;
   - `sudo pmset -c sleep 0 displaysleep 0 disksleep 0` : jamais de veille sur secteur ;
   - Réglages Système → Général → Mise à jour de logiciels → Mises à jour automatiques : tout décocher.
6. Réglages Système → Utilisateurs et groupes → Connexion automatique : ce compte. PM2 démarre avec la session : sans connexion automatique, après une coupure de courant, l'agent attendrait qu'on tape le mot de passe. La connexion automatique est impossible si FileVault est activé : dans ce cas, la personne présente ouvre la session après un redémarrage.

**Changer d'événement** : modifier `EVENT_ID` dans `.env`, puis `pm2 restart the-spot-print-agent --update-env`.

## Fiche de contrôle avant l'ouverture

Dans un terminal : `cd apps/print-agent && npm run check`. La commande vérifie et dit quoi faire pour chaque point :

| Point | Vérifié par |
|---|---|
| Réglages de l'agent, imprimante réelle (pas simulée) | la commande |
| Connexion à internet et à The Spot, événement ouvert | la commande |
| Imprimante branchée, allumée, pas en pause | la commande |
| Agent lancé par PM2, signe de vie reçu par The Spot | la commande |
| Agent relancé au démarrage du Mac | la commande |
| Pas de veille sur secteur, Mac sur secteur | la commande |
| Mises à jour automatiques coupées | la commande (avertissement) |
| Papier et ruban en place, une réserve à portée de main | à l'œil |
| Panneau opérateur ouvert à l'écran (lien opérateur) | à l'œil |
| Partage de connexion du téléphone prêt | à l'œil |
| Écran du MacBook ouvert : refermé, il se met en veille malgré les réglages | à l'œil |

Faire enfin **un tirage d'essai** depuis un téléphone.

## Dépannage

| Ce qu'on voit | Quoi faire |
|---|---|
| Panneau : « L'ordinateur d'impression ne répond plus » | Vérifier le réseau du Mac. Puis `pm2 status` : si l'agent n'est pas `online`, `pm2 restart the-spot-print-agent`. Les photos attendent dans la file, rien n'est perdu. |
| Panneau : « Imprimante débranchée ou éteinte » | Vérifier le câble USB (directement dans le Mac, sans hub) et l'interrupteur. L'état revient en moins de 10 secondes. |
| Panneau : « Imprimante en pause sur l'ordinateur » | Réglages Système → Imprimantes → DS620 → Reprendre l'impression. |
| Panneau : « Plus de papier », « Ruban épuisé », « Papier coincé » | Corriger sur l'imprimante, puis « Réessayer » sur le tirage en échec. |
| Plus de Wi-Fi | Activer le partage de connexion du téléphone et y connecter le Mac. L'agent reprend seul, sans perdre de tirage (testé : coupure puis retour du réseau). |
| Le Mac a redémarré | Avec la connexion automatique, l'agent repart seul. Sinon, ouvrir la session. Puis `npm run check`. |
| Comprendre une panne | `pm2 logs the-spot-print-agent --lines 50`, ou le journal de l'agent dans `apps/print-agent/logs/`. Aucune photo n'y figure. |

## Testé le 2026-12-07

- Agent tué brutalement (`kill -9`) : relancé par PM2 en moins de 4 secondes.
- Relance après coupure réseau : couverte par les tests de l'agent (`print-agent.spec.ts`, « le daemon survit à une coupure »).
- Redémarrage complet du Mac, bascule sur le partage de connexion : à refaire sur place (voir la PR).
