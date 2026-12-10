# Le Mac du salon (SCRUM-42)

Préparé et testé le 2026-12-07 sur le Mac de Germain (MacBook, macOS 14.8), branché en USB à la DNP DS620. Une personne reste à l'ordinateur pendant l'événement : c'est la sécurité retenue pour la v1.

## Installation, une fois

1. Installer le pilote DNP 5.2.7 et ajouter la DS620 dans Réglages Système → Imprimantes (voir `04-impression.md`).
2. Installer Node.js 22 (nodejs.org, version LTS).
3. Copier `apps/print-agent/.env.example` vers `apps/print-agent/.env` et le remplir : Supabase, `PRINTER_NAME=Dai_Nippon_Printing_DP_DS620`. `EVENT_ID` est facultatif : l'événement se choisit au lancement.
4. Lancer `scripts/salon/install-mac.sh` : il compile l'agent, installe PM2 et la rotation de ses journaux (5 × 5 Mo). Il peut être relancé sans risque et ne laisse rien tourner.
5. Conseillé pendant le salon : Réglages Système → Général → Mise à jour de logiciels → Mises à jour automatiques, tout décocher.

## Lancer et arrêter l'impression

**Choix de Germain (2026-12-07)** : rien ne tourne en arrière-plan ni au démarrage du Mac, qui est aussi son ordinateur personnel. L'impression se lance à la main :

```
scripts/salon/start.sh
```

Dans une fenêtre de Terminal laissée ouverte. Tant qu'elle tourne :
- l'agent imprime ;
- PM2 le relance en 2 s s'il s'arrête ;
- le Mac, l'écran et le disque restent éveillés (`caffeinate`), sans réglage système ni mot de passe.

La commande compile l'agent, **demande quel événement imprimer** (SCRUM-76), le lance, affiche la fiche de contrôle, puis le journal de l'agent. **Ctrl+C ou fermer la fenêtre arrête tout** : l'agent finit le tirage en cours (30 s au plus), PM2 s'arrête, le Mac peut de nouveau se mettre en veille.

Après un redémarrage du Mac, la personne présente rouvre la session et relance la commande.

**Choisir l'événement (SCRUM-76)** : au lancement, la liste numérotée des événements ouverts s'affiche (nom, date, code court) ; taper le numéro, ou Entrée pour celui proposé (le dernier imprimé sur ce Mac, sinon `EVENT_ID` du `.env`). Pour le donner directement : `scripts/salon/start.sh MARI23` (code court, visible dans l'admin). Un événement fermé ou un code inconnu arrête le lancement avec un message. Sans réseau, on propose de garder le dernier événement : l'agent attend la connexion. Le dernier choix est gardé dans `apps/print-agent/.last-event` (ignoré par git) ; `.env` n'est jamais réécrit. **Changer d'événement** : Ctrl+C, puis relancer et choisir. Plus tard, l'admin décidera quel poste imprime quel événement (SCRUM-77).

## Fiche de contrôle avant l'ouverture

Elle s'affiche au lancement de `start.sh`. Pour la relancer dans un autre terminal : `cd apps/print-agent && npm run check`. Chaque point dit quoi faire s'il ne va pas :

| Point | Vérifié par |
|---|---|
| Réglages de l'agent, imprimante réelle (pas simulée) | la commande |
| Connexion à internet et à The Spot, événement ouvert | la commande |
| Imprimante branchée, allumée, pas en pause | la commande |
| Agent lancé par PM2, signe de vie reçu par The Spot | la commande |
| Mac maintenu éveillé, sur secteur | la commande |
| Mises à jour automatiques coupées | la commande (avertissement) |
| Papier et ruban en place, une réserve à portée de main | à l'œil |
| Panneau opérateur ouvert à l'écran (lien opérateur) | à l'œil |
| Fenêtre de l'agent laissée ouverte | à l'œil |
| Partage de connexion du téléphone prêt | à l'œil |
| Écran du MacBook ouvert : refermé, il se met en veille malgré les réglages | à l'œil |

Faire enfin **un tirage d'essai** depuis un téléphone.

## Dépannage

| Ce qu'on voit | Quoi faire |
|---|---|
| Panneau : « L'ordinateur d'impression ne répond plus » | Vérifier le réseau du Mac. Puis la fenêtre de l'agent : si elle est fermée ou affiche « Impression arrêtée », relancer `scripts/salon/start.sh`. Les photos attendent dans la file, rien n'est perdu. |
| Panneau : « Imprimante débranchée ou éteinte » | Vérifier le câble USB (directement dans le Mac, sans hub) et l'interrupteur. L'état revient en moins de 10 secondes. |
| Panneau : « Imprimante en pause sur l'ordinateur » | Réglages Système → Imprimantes → DS620 → Reprendre l'impression. |
| Panneau : « Plus de papier », « Ruban épuisé », « Papier coincé » | Corriger sur l'imprimante, puis « Réessayer » sur le tirage en échec. |
| Plus de Wi-Fi | Activer le partage de connexion du téléphone et y connecter le Mac. L'agent reprend seul, sans perdre de tirage (testé : coupure puis retour du réseau). |
| Le Mac a redémarré | Ouvrir la session, relancer `scripts/salon/start.sh`. |
| Comprendre une panne | Le journal défile dans la fenêtre de l'agent ; l'historique est dans `apps/print-agent/logs/`. Aucune photo n'y figure. |

## Testé le 2026-12-07

- Agent tué brutalement (`kill -9`) : relancé par PM2 en moins de 4 secondes.
- Relance après coupure réseau : couverte par les tests de l'agent (`print-agent.spec.ts`, « le daemon survit à une coupure »).
- `start.sh` lancé puis Ctrl+C : fiche toute verte, Mac maintenu éveillé, puis plus aucun processus après l'arrêt.
- Bascule sur le partage de connexion : à faire sur place.
