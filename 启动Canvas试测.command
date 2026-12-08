#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export DATA_DIR="${DATA_DIR:-$PWD/.canvas-local}"
export PORT="${PORT:-18942}"
url="http://127.0.0.1:$PORT/"
ready() { curl --noproxy '*' -fsS --max-time 2 "$url" 2>/dev/null | grep -Fq 'id="openCanvasImport"'; }
if ready; then open "$url"; exit 0; fi
if [[ ! -d node_modules ]]; then
  echo '首次使用请在此目录运行 npm ci --omit=dev，再双击此文件。'
  exit 1
fi
if [[ -z "${CANVAS_LOCAL_MODEL:-}" ]] && curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:11434/api/tags 2>/dev/null | grep -Fq 'qwen2.5:1.5b'; then
  export CANVAS_LOCAL_MODEL=qwen2.5:1.5b
fi
node --env-file-if-exists=.env server.mjs &
app_pid=$!
trap 'kill "$app_pid" 2>/dev/null || true' EXIT
for attempt in {1..40}; do
  if ready; then open "$url"; break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then wait "$app_pid"; fi
  sleep 0.2
done
wait "$app_pid"
