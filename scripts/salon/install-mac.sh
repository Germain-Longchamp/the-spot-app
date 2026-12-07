#!/bin/bash
# Prépare le Mac du salon pour l'agent d'impression (SCRUM-42).
# Sans danger à relancer : chaque étape vérifie ce qui est déjà fait.
# N'installe aucun démarrage automatique : l'impression se lance à la main
# avec scripts/salon/start.sh.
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

step "Rotation des journaux de PM2"
pm2 describe pm2-logrotate >/dev/null 2>&1 || pm2 install pm2-logrotate >/dev/null
pm2 set pm2-logrotate:max_size 5M >/dev/null
pm2 set pm2-logrotate:retain 5 >/dev/null
pm2 kill >/dev/null 2>&1 || true
echo "5 fichiers de 5 Mo au plus"

cat <<MSG

Installation terminée. Rien ne tourne en arrière-plan.

Pour lancer l'impression : scripts/salon/start.sh
  (laisser la fenêtre ouverte ; Ctrl+C pour arrêter)

Conseillé pendant le salon : Réglages Système → Général → Mise à jour de
logiciels → Mises à jour automatiques : tout décocher.
MSG
