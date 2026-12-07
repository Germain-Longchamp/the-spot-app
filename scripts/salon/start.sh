#!/bin/bash
# Lance l'impression pour le salon (SCRUM-42), au premier plan.
# Tant que cette fenêtre reste ouverte : l'agent tourne, PM2 le relance s'il
# s'arrête, et le Mac ne se met pas en veille. Ctrl+C (ou fermer la fenêtre)
# arrête tout : rien ne reste en arrière-plan.
set -euo pipefail

AGENT_DIR="$(cd "$(dirname "$0")/../../apps/print-agent" && pwd)"
NAME="the-spot-print-agent"
cd "$AGENT_DIR"

if ! command -v pm2 >/dev/null; then
  echo "PM2 manque : lancer d'abord scripts/salon/install-mac.sh"
  exit 1
fi

stopped=0
stop() {
  [ "$stopped" = 1 ] && return
  stopped=1
  echo
  echo "Arrêt de l'agent (il finit le tirage en cours)…"
  pm2 delete "$NAME" >/dev/null 2>&1 || true
  pm2 kill >/dev/null 2>&1 || true
  echo "Impression arrêtée."
}
trap stop EXIT
trap 'exit 130' INT TERM HUP

# Mac, écran et disque éveillés tant que ce script tourne.
caffeinate -dims -w $$ &

npm run build --silent
pm2 delete "$NAME" >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs >/dev/null
sleep 3

node --env-file-if-exists=.env dist/check.js || true

echo
echo "L'impression tourne. Laisser cette fenêtre ouverte ; Ctrl+C pour arrêter."
echo
pm2 logs "$NAME" --raw --lines 0
