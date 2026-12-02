#!/usr/bin/env bash
# Run ONLY while the owner has confirmed analytics.control.enabled=false.
# No credentials or actual user data. No production enable/trigger install.
set -euo pipefail
endpoint='https://jxymdjkzbjntfbbyjdfa.supabase.co/functions/v1/beta-analytics-ingest'
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
check(){
 local expected_code=$1 expected_body=$2; shift 2
 local code
 code=$(curl --silent --show-error --max-time 12 --output "$tmp" --write-out '%{http_code}' "$@" "$endpoint")
 printf 'HTTP %s: ' "$code"; cat "$tmp"; printf '\n'
 [[ "$code" == "$expected_code" ]] || { echo "Expected HTTP $expected_code" >&2; exit 1; }
 if [[ -n "$expected_body" ]]; then
   python3 - "$tmp" "$expected_body" <<'PY'
import json,sys
assert json.load(open(sys.argv[1]))['status']==sys.argv[2]
PY
 fi
}
origin='Origin: http://localhost:3000'
check 204 '' -X OPTIONS -H "$origin" -H 'Access-Control-Request-Method: POST'
check 403 origin_denied -X POST -H 'Origin: https://example.invalid' -H 'Content-Type: application/json' -d '{}'
check 405 method_denied -X GET -H "$origin"
check 400 invalid_batch -X POST -H "$origin" -H 'Content-Type: application/json' -d '{}'
# Empty object deliberately fails any event-level validation if the kill switch was accidentally enabled.
check 200 disabled -X POST -H "$origin" -H 'Content-Type: application/json' -d '{"events":[{}]}'
check 200 disabled -X POST -H "$origin" -H 'Content-Type: application/json' -d '{"claim_receipt":"00000000-0000-4000-8000-000000000001"}'
echo 'PASS: 6 live HTTP disabled-mode checks. No actual signup or authenticated claim has been validated.'
