#!/bin/bash
# Starts all of FEMME with one command: the website, the server, the database, and the address the phone app uses.
#   ./start.sh            everything, and the address for the phone
#   ./start.sh --backup   the same, with a temporary address (when the network blocks the permanent one)
#   ./start.sh --local    this computer only
# Stop with Ctrl-C: the phone address closes, FEMME itself keeps running. "docker compose stop" stops FEMME.
set -u
cd "$(dirname "$0")" || exit 1
mode="${1:-}"
say() { printf '\n%s\n' "$*"; }
# a value from .env, without running the file
setting() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 | tr -d '"'"'"'\r ' || true; }
PORT="${FEMME_PORT:-$(setting FEMME_PORT)}"; PORT="${PORT:-3000}"; export FEMME_PORT="$PORT"
LOCAL="http://127.0.0.1:$PORT"
answers() { curl -fsS -m 8 -o /dev/null "$1/api/auth/google/client" 2>/dev/null; }

command -v docker >/dev/null || { say "Docker is not installed. Get Docker Desktop: https://www.docker.com/products/docker-desktop/"; exit 1; }
if ! docker info >/dev/null 2>&1; then
  say "Opening Docker..."
  [ "$(uname)" = Darwin ] && open -a Docker
  for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || { say "Docker did not start. Open Docker Desktop, wait until it is running, then try again."; exit 1; }
fi

say "Starting FEMME. The first time takes several minutes."
# speaking to FEMME AI: on when the speech model is on this computer
SPEECH="${FEMME_SPEECH_MODEL:-$(setting FEMME_SPEECH_MODEL)}"; SPEECH="${SPEECH:-$HOME/femme-models/whisper/ggml-small.bin}"; voice=off
if [ -f "$SPEECH" ]; then
  extra=""; [ -f docker-compose.override.yml ] && extra="-f docker-compose.override.yml"
  # shellcheck disable=SC2086
  FEMME_SPEECH_MODEL="$SPEECH" docker compose -f docker-compose.yml $extra -f docker-compose.voice.yml up --build -d && voice=on || say "Voice could not be added. Starting FEMME without it."
fi
[ "$voice" = on ] || docker compose up --build -d || { say "FEMME did not start. The lines above say why."; exit 1; }
for _ in $(seq 120); do answers "$LOCAL" && break; sleep 3; done
answers "$LOCAL" || { say "FEMME is taking too long. See: docker compose logs --tail 50"; exit 1; }
say "FEMME is ready on this computer: http://localhost:$PORT"
[ "$voice" = on ] && echo "Speaking to FEMME AI is on." || echo "Speaking to FEMME AI is off: no speech model here (docs/PHONE-APP.md)."
[ "$mode" = --local ] && exit 0

command -v cloudflared >/dev/null || { say "The phone app also needs cloudflared. On a Mac: brew install cloudflared. Then run ./start.sh again."; exit 1; }
TOKEN="$(setting CLOUDFLARE_TUNNEL_TOKEN)"; PUBLIC="$(setting FEMME_PUBLIC_URL)"; PUBLIC="${PUBLIC%/}"
LOG="$(mktemp -t femme-tunnel.XXXXXX)"; tunnel=""; awake=""
finish() { trap - EXIT INT TERM; [ -n "$tunnel" ] && kill "$tunnel" 2>/dev/null; [ -n "$awake" ] && kill "$awake" 2>/dev/null; rm -f "$LOG"; say "The phone address is closed. FEMME still runs on http://localhost:$PORT"; exit 0; }
trap finish EXIT INT TERM
# the laptop must not fall asleep while a phone is using it
command -v caffeinate >/dev/null && { caffeinate -ims & awake=$!; }

permanent() { TUNNEL_TOKEN="$TOKEN" cloudflared tunnel --no-autoupdate run >"$LOG" 2>&1 & tunnel=$!; }
temporary() { : >"$LOG"; cloudflared tunnel --no-autoupdate --url "$LOCAL" >"$LOG" 2>&1 & tunnel=$!; }
wait_for() { for _ in $(seq "$2"); do answers "$1" && return 0; kill -0 "$tunnel" 2>/dev/null || return 1; sleep 2; done; return 1; }
open_temporary() {
  temporary; ADDRESS=""
  for _ in $(seq 30); do ADDRESS="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | head -1)"; [ -n "$ADDRESS" ] && break; sleep 1; done
  [ -n "$ADDRESS" ] || return 1
  sleep 4; wait_for "$ADDRESS" 30 || say "The address is made, but it does not answer yet. Give it a minute."
  say "Phone address (temporary): $ADDRESS"
  echo "Type it into the app when it asks where FEMME is, or choose Use another address. Do not post it publicly."
}

kind=temporary
if [ "$mode" != --backup ] && [ -n "$TOKEN" ] && [ -n "$PUBLIC" ]; then
  say "Opening the permanent address..."
  permanent
  if wait_for "$PUBLIC" 20; then kind=permanent; say "Phone address: $PUBLIC"; echo "Type it into the app the first time. After that, just open FEMME."
  else kill "$tunnel" 2>/dev/null; say "The permanent address does not answer. This network may block it, so here is a temporary one."; fi
elif [ "$mode" != --backup ]; then say "No permanent address is set up yet (see docs/PHONE-APP.md), so here is a temporary one."; fi
[ "$kind" = permanent ] || open_temporary || { say "No phone address could be opened. Check the internet connection."; exit 1; }

say "Leave this window open while you use the phone. Ctrl-C closes the phone address."
while true; do
  sleep 5
  kill -0 "$tunnel" 2>/dev/null && continue
  say "The connection dropped. Opening it again..."
  if [ "$kind" = permanent ]; then permanent; else open_temporary || true; fi
done
