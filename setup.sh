#!/usr/bin/env bash
# One-time setup: browser, voice engine and models (about 2 GB in total).
set -euo pipefail
cd "$(dirname "$0")"
need() { command -v "$1" >/dev/null || { echo "Please install $1 first ($2)"; exit 1; }; }
need node https://nodejs.org
need ffmpeg https://ffmpeg.org/download.html
if ! node -e "require('playwright')" 2>/dev/null; then
  npm install --no-fund --no-audit
  npx playwright install chromium
fi
if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null; then uv venv -q -p 3.12 .venv
  else need python3 https://python.org; python3 -m venv .venv; fi
fi
if command -v uv >/dev/null; then uv pip install -q -p .venv -r requirements.txt
else .venv/bin/python -m pip install -q -r requirements.txt; fi
.venv/bin/python -c "import sys; sys.path.insert(0, 'src'); import voice, models; voice.ensure_models(); models.speech(); models.vad(); models.face()"
echo "✓ Ready. Start the app: npm start"
