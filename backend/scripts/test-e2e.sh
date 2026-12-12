#!/usr/bin/env bash
# End-to-end API tests against a throwaway PostgreSQL instance.
#
#   npm run test:e2e
#
# Creates a private cluster in a temp directory (needs PostgreSQL server
# binaries, e.g. /usr/lib/postgresql/17/bin), applies the Prisma migrations,
# starts the API from source on a spare port, runs tests/e2e/*.test.mjs in
# order and tears everything down. The real database is never touched.
set -euo pipefail

cd "$(dirname "$0")/.."

PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found; set PG_BIN"; exit 1; }

PG_PORT="${E2E_PG_PORT:-55433}"
API_PORT="${E2E_API_PORT:-5098}"
WORK="$(mktemp -d -t pharma-e2e-XXXXXX)"
API_PID=""

cleanup() {
  # The API runs in its own process group (npx → tsx → node); stop all of it
  [ -n "$API_PID" ] && kill -- "-$API_PID" 2>/dev/null || true
  "$PG_BIN/pg_ctl" -D "$WORK/pg" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "▸ Starting throwaway PostgreSQL on port $PG_PORT"
"$PG_BIN/initdb" -D "$WORK/pg" -U tester --auth=trust >/dev/null
"$PG_BIN/pg_ctl" -D "$WORK/pg" -o "-p $PG_PORT -k $WORK -c listen_addresses=127.0.0.1" -l "$WORK/pg.log" start >/dev/null
sleep 1
psql -h 127.0.0.1 -p "$PG_PORT" -U tester -d postgres -qc "create database pharma_e2e" >/dev/null

export DATABASE_URL="postgresql://tester@127.0.0.1:$PG_PORT/pharma_e2e"
echo "▸ Applying migrations"
npx prisma migrate deploy >/dev/null

if curl -s "http://localhost:$API_PORT/health" >/dev/null 2>&1; then
  echo "Port $API_PORT is already in use — stop that process or set E2E_API_PORT"; exit 1
fi

echo "▸ Starting API on port $API_PORT"
mkdir -p "$WORK/uploads"
PORT="$API_PORT" NODE_ENV=test CORS_ORIGIN=http://localhost UPLOAD_DIR="$WORK/uploads" \
  JWT_SECRET=e2e-access-secret JWT_REFRESH_SECRET=e2e-refresh-secret \
  MASTER_ADMIN_EMAIL=master@test.local MASTER_ADMIN_PASSWORD=Master@12345 SMTP_HOST= \
  ANTHROPIC_API_KEY=e2e-test-key ANTHROPIC_BASE_URL="http://127.0.0.1:${E2E_MOCK_AI_PORT:-5097}" \
  RAZORPAY_KEY_ID=rzp_test_e2e RAZORPAY_KEY_SECRET=e2e-key-secret RAZORPAY_WEBHOOK_SECRET=e2e-webhook-secret \
  RAZORPAY_API_BASE="http://127.0.0.1:${E2E_MOCK_PAY_PORT:-5096}" BILL_STORAGE_DIR="$WORK/bills" \
  DRUG_DB_BASE="http://127.0.0.1:${E2E_MOCK_DRUG_PORT:-5095}" NATIONAL_INDEX_FILE= \
  setsid npx tsx src/app.ts > "$WORK/api.log" 2>&1 &
API_PID=$!
for _ in $(seq 1 40); do curl -sf "http://localhost:$API_PORT/health" >/dev/null && break; sleep 0.5; done
curl -sf "http://localhost:$API_PORT/health" >/dev/null || { echo "API failed to start:"; tail -30 "$WORK/api.log"; exit 1; }

export E2E_API_URL="http://localhost:$API_PORT/api"
status=0
for t in tests/e2e/*.test.mjs; do
  echo "▸ $t"
  if node "$t" > "$WORK/out.txt" 2>&1; then rc=0; else rc=$?; fi
  grep -E "^FAIL" "$WORK/out.txt" || true
  tail -1 "$WORK/out.txt"
  [ "$rc" -ne 0 ] && status=1
done

grep -q "Unhandled error" "$WORK/api.log" && { echo "⚠ API logged unhandled errors:"; grep -A3 "Unhandled error" "$WORK/api.log" | head -20; status=1; }
exit $status
