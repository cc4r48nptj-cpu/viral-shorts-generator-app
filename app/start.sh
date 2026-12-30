#!/usr/bin/env bash
# Starts the app in the background and prints its link. Safe to run again at any time.
cd "$(dirname "$0")/.." || exit 1
port=${PORT:-4600}; log=out/app.log
up() { curl -s -o /dev/null "http://127.0.0.1:$port/"; }
if ! up; then
  # Finish the setup if it was interrupted. This is quick when nothing is missing.
  { command -v ffmpeg >/dev/null || { sudo apt-get update && sudo apt-get install -y ffmpeg python3-venv; }; } && ./setup.sh ||
    { echo "Setup did not finish. Please send a screenshot of the lines above."; exit 1; }
  NO_OPEN=1 nohup setsid node app/server.mjs > "$log" 2>&1 < /dev/null &
  for _ in $(seq 30); do sleep 1; up && break; kill -0 $! 2>/dev/null || break; done
fi
if ! up; then echo "The app did not start:"; cat "$log"; exit 1; fi
link="http://127.0.0.1:$port"
[ -n "${CODESPACE_NAME:-}" ] && link="https://$CODESPACE_NAME-$port.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
printf '\n  ✓ Gold Shorts is running. Tap this link:\n\n  %s\n\n' "$link"
