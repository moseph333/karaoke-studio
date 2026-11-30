#!/bin/sh
# Starts a studio for the browser tests on the given port: the built frontend over a fresh
# demo library (backend/tools/seed_demo.py) in a data folder of its own, which is removed
# when the server stops. No network, models or GPU are needed.
#
#   sh browser-tests/serve.sh 8811
#
# EMPTY_LIBRARY=1 starts it with no songs at all, as a studio is on its first day.
#
# Which Python runs it: $PYTHON, else the repo's venv, else python3. The passphrases and
# every other option come from the environment (playwright.config.ts sets them), so a
# developer's own .env never decides what the tests run against.
set -eu

PORT=${1:?usage: serve.sh <port>}
cd "$(dirname "$0")/.."

if [ ! -f frontend/dist/index.html ]; then
  echo "browser-tests: frontend/dist is missing. Build it first: (cd frontend && npm run build)" >&2
  exit 1
fi

PY=${PYTHON:-}
if [ -z "$PY" ]; then
  if [ -x venv/bin/python ]; then PY=venv/bin/python; else PY=python3; fi
fi

DATA=$(mktemp -d "${TMPDIR:-/tmp}/karaoke-browser-tests.XXXXXX")
SERVER=
# Stopped by a signal or by the server ending: the server goes with it, then its data
cleanup() {
  if [ -n "$SERVER" ]; then
    kill "$SERVER" 2>/dev/null || true
    wait "$SERVER" 2>/dev/null || true
  fi
  rm -rf "$DATA"
}
trap cleanup EXIT
trap 'exit 0' INT TERM
export KARAOKE_DATA_DIR="$DATA"

if [ "${EMPTY_LIBRARY:-}" != "1" ]; then
  "$PY" -m backend.tools.seed_demo
fi
"$PY" -m uvicorn backend.main:app --host 127.0.0.1 --port "$PORT" --log-level warning &
SERVER=$!
wait "$SERVER"
