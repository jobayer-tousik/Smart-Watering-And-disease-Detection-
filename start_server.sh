#!/usr/bin/env bash
# Starts the PlantRail server (website + API) on macOS / Linux.
#   ./start_server.sh           normal mode, talks to your ESP32 boards (see .env)
#   ./start_server.sh --mock    demo mode with simulated hardware, no ESP32 needed
set -e
cd "$(dirname "$0")"

if [ ! -d .venv ]; then
  echo "Creating Python virtual environment..."
  python3 -m venv .venv
fi
.venv/bin/python -m pip install -q -r server/requirements.txt

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example - open it and fill in your values."
fi

echo
echo " PlantRail is starting on http://localhost:8000"
echo
exec .venv/bin/python -m server "$@"
