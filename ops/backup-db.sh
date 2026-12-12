#!/usr/bin/env bash
# Nightly PostgreSQL backup for PharmaSmart.
# Reads DATABASE_URL from backend/.env, writes a compressed custom-format dump
# and keeps the last $KEEP_DAYS days. Restore with:
#   pg_restore --clean --no-owner -d <database> <file.dump>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${BACKUP_DIR:-/home/sysadmin/pharmaSaaS-backups/db}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$DEST"
umask 077

# Split the URL by hand: the password may contain '@', which breaks URL parsing
eval "$(python3 - "$ROOT/backend/.env" <<'PY'
import re, sys, shlex
url = next(l.split('=', 1)[1].strip().strip('"') for l in open(sys.argv[1]) if l.startswith('DATABASE_URL='))
u, p, h, port, db = re.match(r'postgresql://([^:]+):(.*)@([^@/:]+)(?::(\d+))?/([^?]+)', url).groups()
for k, v in dict(PGUSER=u, PGPASSWORD=p, PGHOST=h, PGPORT=port or '5432', PGDATABASE=db).items():
    print(f"export {k}={shlex.quote(v)}")
PY
)"

FILE="$DEST/${PGDATABASE}_$(date +%Y%m%d-%H%M).dump"
pg_dump --format=custom --no-owner --file="$FILE"
pg_restore --list "$FILE" >/dev/null   # fails loudly if the dump is unreadable
find "$DEST" -name "${PGDATABASE}_*.dump" -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
