#!/bin/bash
# Lance l'impression pour le salon (SCRUM-42), au premier plan.
# Tant que cette fenêtre reste ouverte : l'agent tourne, PM2 le relance s'il
# s'arrête, et le Mac ne se met pas en veille. Ctrl+C (ou fermer la fenêtre)
# arrête tout : rien ne reste en arrière-plan.
#
# Au lancement, il demande quel événement imprimer (SCRUM-77 viendra le
# décider depuis l'admin). Pour le donner directement : start.sh CODE
# (le code court de l'événement, visible dans l'admin).
set -euo pipefail

AGENT_DIR="$(cd "$(dirname "$0")/../../apps/print-agent" && pwd)"
NAME="the-spot-print-agent"
cd "$AGENT_DIR"

if ! command -v pm2 >/dev/null; then
  echo "PM2 manque : lancer d'abord scripts/salon/install-mac.sh"
  exit 1
fi

CHOICE="$(mktemp -t the-spot-event)"
stopped=0
started=0
stop() {
  rm -f "$CHOICE"
  [ "$stopped" = 1 ] && return
  stopped=1
  [ "$started" = 1 ] || return 0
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

# Quel événement imprimer : liste des événements ouverts, ou le code passé.
node --env-file-if-exists=.env dist/choose-event.js "$@" --out "$CHOICE"
EVENT_ID="$(sed -n 1p "$CHOICE")"
EVENT_NAME="$(sed -n 2p "$CHOICE")"
export EVENT_ID

started=1
pm2 delete "$NAME" >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs --update-env >/dev/null
sleep 3

node --env-file-if-exists=.env dist/check.js || true

echo
echo "L'impression tourne pour « $EVENT_NAME »."
echo "Laisser cette fenêtre ouverte ; Ctrl+C pour arrêter."
echo
pm2 logs "$NAME" --raw --lines 0
