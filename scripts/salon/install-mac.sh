#!/bin/bash
# Prépare le Mac du salon pour l'agent d'impression (SCRUM-42).
# Sans danger à relancer : chaque étape vérifie ce qui est déjà fait.
# Les commandes qui demandent le mot de passe du Mac (sudo) sont affichées
# à la fin, à taper soi-même.
set -euo pipefail

AGENT_DIR="$(cd "$(dirname "$0")/../../apps/print-agent" && pwd)"
NAME="the-spot-print-agent"
cd "$AGENT_DIR"

step() { printf '\n▶ %s\n' "$1"; }

step "Node.js 22 ou plus"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "Node.js 22 manque : l'installer depuis https://nodejs.org (version LTS), puis relancer ce script."
  exit 1
fi
node -v

step "Réglages de l'agent (.env)"
if [ ! -f .env ]; then
  echo "apps/print-agent/.env manque : copier .env.example vers .env et le remplir, puis relancer."
  exit 1
fi
chmod 600 .env
echo "présents"

step "Dépendances et compilation de l'agent"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent

step "PM2, qui garde l'agent en marche"
if ! command -v pm2 >/dev/null; then
  npm install -g pm2 --no-audit --no-fund --loglevel=error
fi
pm2 -v

step "Lancement de l'agent"
if pm2 describe "$NAME" >/dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --update-env
else
  pm2 start ecosystem.config.cjs
fi

step "Rotation des journaux de PM2"
pm2 describe pm2-logrotate >/dev/null 2>&1 || pm2 install pm2-logrotate >/dev/null
pm2 set pm2-logrotate:max_size 5M >/dev/null
pm2 set pm2-logrotate:retain 5 >/dev/null
echo "5 fichiers de 5 Mo au plus"

pm2 save

STARTUP="$(pm2 startup launchd 2>/dev/null | grep -E '^sudo ' || true)"
if [ -z "$STARTUP" ]; then
  STARTUP="pm2 startup   (puis la commande sudo qu’il affiche)"
fi

cat <<MSG

Il reste trois réglages qui demandent le mot de passe du Mac. Tapez :

  1. Relancer l'agent au démarrage du Mac :
     $STARTUP

  2. Jamais de veille sur secteur :
     sudo pmset -c sleep 0 displaysleep 0 disksleep 0

  3. Pas de mise à jour automatique pendant le salon :
     Réglages Système → Général → Mise à jour de logiciels → Mises à jour automatiques : tout décocher

Puis, pour que l'agent reparte sans personne après un redémarrage :
  Réglages Système → Utilisateurs et groupes → Connexion automatique : ce compte

Enfin, vérifier : cd apps/print-agent && npm run check
MSG
