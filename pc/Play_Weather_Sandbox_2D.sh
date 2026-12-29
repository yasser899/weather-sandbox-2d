#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
URL="http://127.0.0.1:${PORT}/index.html"
echo "Weather Sandbox 2D running at ${URL} (Ctrl+C to quit)"
python3 -m http.server "${PORT}" --bind 127.0.0.1 --directory "${DIR}/www" >/dev/null 2>&1 &
PID=$!
trap 'kill ${PID} 2>/dev/null || true' EXIT
sleep 0.6
if command -v google-chrome >/dev/null 2>&1; then
  google-chrome --app="${URL}" --window-size=1280,800 >/dev/null 2>&1 &
elif command -v chromium >/dev/null 2>&1; then
  chromium --app="${URL}" --window-size=1280,800 >/dev/null 2>&1 &
elif command -v open >/dev/null 2>&1; then
  open "${URL}"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "${URL}" >/dev/null 2>&1 &
fi
wait "${PID}"
