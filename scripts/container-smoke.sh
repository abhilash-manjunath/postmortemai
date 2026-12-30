#!/usr/bin/env bash
set -euo pipefail
image="${1:?Usage: container-smoke.sh IMAGE}"
name="postmortemai-smoke-$$"
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run --detach --name "$name" --read-only --cap-drop ALL --security-opt no-new-privileges \
  --publish 127.0.0.1::8080 "$image" >/dev/null
port=$(docker port "$name" 8080/tcp | sed 's/.*://')
base="http://127.0.0.1:$port"
ready=false
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 "$base/readyz" >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
if [[ "$ready" != true ]]; then docker logs "$name"; exit 1; fi
curl -fsS "$base/healthz" | grep '"status":"ok"' >/dev/null
curl -fsS "$base/" | grep 'PostmortemAI' >/dev/null
curl -fsS "$base/api-docs.html" | grep 'Developer API v1' >/dev/null
curl -fsS "$base/favicon.svg" | grep '<svg' >/dev/null
curl -fsS "$base/openapi.json" | python3 -c 'import sys,json; assert "/api/v1/postmortem" in json.load(sys.stdin)["paths"]'
test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{"email":"invalid"}' "$base/api/waitlist")" = 400
test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$base/api/postmortem")" = 503
test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$base/api/v1/postmortem")" = 503
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/v1/usage")" = 503
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/package.json")" = 404
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/.git/config")" = 404
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/local.settings.json")" = 404
test "$(docker exec "$name" id -u)" != 0
docker stop --time 40 "$name" >/dev/null
test "$(docker inspect -f '{{.State.ExitCode}}' "$name")" = 0
echo 'Container smoke tests passed.'
