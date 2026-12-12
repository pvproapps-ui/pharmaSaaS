#!/usr/bin/env bash
# Build the national medicine search file from an extracted DISB package.
# Usage: ops/disb/export.sh /path/to/DrugInfromationServiceBundle_vX [out.tsv]
# Needs a JDK 17+ (javac). Re-run after installing each new DISB release.
set -euo pipefail
DISB="${1:?DISB folder}"; OUT="${2:-$DISB/medicines.tsv}"
HERE="$(cd "$(dirname "$0")" && pwd)"; WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
python3 -I -c "import zipfile,sys,re
z=zipfile.ZipFile(sys.argv[1]); n=[x for x in z.namelist() if re.search(r'lib/lucene-core-[^/]+\.jar$',x)][0]
open(sys.argv[2],'wb').write(z.read(n))" "$(ls "$DISB"/disb-*.jar | head -1)" "$WORK/lucene-core.jar"
java -cp "$WORK/lucene-core.jar" "$HERE/Export.java" "$DISB/Data/data" "$OUT"
