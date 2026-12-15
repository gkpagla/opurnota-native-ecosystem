#!/usr/bin/env bash
# Builds or updates the STAGING Supabase database (project pvizxlcggtmvzicrrjev).
#   1. First run only: removes the old empty prototype tables, then loads the live schema reference
#      (tests/current-live-parity) exactly as the parity tests do.
#   2. Every run: applies each sandbox migration that is not applied yet, in the tested order
#      (same order as tests/sandbox-e2e). A file that changed after it was applied stops the run;
#      it is never replayed silently.
# Synthetic data only. Never point this at the live project.
set -euo pipefail

: "${STAGING_DB_URL:?STAGING_DB_URL is required}"
STAGING_REF=pvizxlcggtmvzicrrjev
LIVE_REF=vjtiidrjhlscirhwcufa
case "$STAGING_DB_URL" in
  *"$LIVE_REF"*) echo "Refusing: this is the LIVE project." >&2; exit 1 ;;
  *"$STAGING_REF"*) ;;
  *) echo "Refusing: STAGING_DB_URL does not name the staging project $STAGING_REF." >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PARITY="$ROOT/tests/current-live-parity"
SANDBOX="$ROOT/supabase/sandbox"
HERE="$ROOT/supabase/staging"
PSQL=(psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -X -q)
DRY_RUN="${DRY_RUN:-0}"

run_file() { # name file [transform]
  local name=$1 file=$2
  local sum; sum=$(sha256sum "$file" | cut -d' ' -f1)
  local prev; prev=$("${PSQL[@]}" -At -c "SELECT sha256 FROM staging_meta.applied WHERE name='$name'")
  if [ -n "$prev" ]; then
    if [ "$prev" = "$sum" ]; then echo "skip  $name"; return 0; fi
    # Grants files only GRANT/REVOKE (idempotent) and are re-run every time anyway: apply the new version.
    if [ "${3:-}" != rerun ]; then echo "STOP: $name changed after it was applied to staging. Add a new migration instead." >&2; exit 1; fi
    echo "reapply $name (grants changed)"
    [ "$DRY_RUN" = 1 ] && return 0
    { echo 'BEGIN;'; cat "$file"; echo "UPDATE staging_meta.applied SET sha256='$sum' WHERE name='$name';"; echo 'COMMIT;'; } | "${PSQL[@]}"
    return 0
  fi
  echo "apply $name"
  [ "$DRY_RUN" = 1 ] && return 0
  { echo 'BEGIN;'; if [ "${3:-}" = fnfix ]; then echo "SET LOCAL check_function_bodies = off;"; sed -E 's/^([ \t]*\$function\$)[ \t]*$/\1;/' "$file"; else cat "$file"; fi
    echo "INSERT INTO staging_meta.applied(name, sha256) VALUES ('$name', '$sum');"; echo 'COMMIT;'; } | "${PSQL[@]}"
}

"${PSQL[@]}" -f "$HERE/00-meta.sql"

# Baseline = live schema reference (first run only; the prelude drops the empty prototype tables).
if [ -z "$("${PSQL[@]}" -At -c "SELECT 1 FROM staging_meta.applied WHERE name='baseline/production-schema-reference.sql'")" ]; then
  run_file baseline/00-remove-prototype.sql "$HERE/01-remove-prototype.sql"
fi
run_file baseline/production-schema-reference.sql "$PARITY/production-schema-reference.sql" fnfix
run_file baseline/identities.sql "$PARITY/identities.sql"
run_file baseline/indexes.sql "$PARITY/indexes.sql"
run_file baseline/view-options.sql "$PARITY/view-options.sql"
run_file baseline/security.sql "$PARITY/security.sql"
run_file baseline/live-extras.sql "$HERE/02-live-extras.sql"

# Sandbox migrations. Order matters: V3 004 REPLACES cash_start_call/cash_incoming, and the safety
# file 20261215000100 then patches them. So: admin foundation files (before 20261215), then V3
# (grants last), then every later sandbox migration (safety, account guard, finance, booking), then push.
EARLY_BEFORE=20261215
migs=$(ls "$SANDBOX/migrations"/*.sql | sort)
for f in $migs; do [[ "$(basename "$f")" < "$EARLY_BEFORE" ]] && run_file "sandbox/migrations/$(basename "$f")" "$f"; done
v3=$(ls "$SANDBOX/v3"/*.sql | sort)
for f in $(echo "$v3" | grep -v grants); do run_file "sandbox/v3/$(basename "$f")" "$f"; done
for f in $(echo "$v3" | grep grants); do run_file "sandbox/v3/$(basename "$f")" "$f" rerun; done
for f in $migs; do [[ "$(basename "$f")" < "$EARLY_BEFORE" ]] || run_file "sandbox/migrations/$(basename "$f")" "$f"; done
for f in $(ls "$SANDBOX/push"/*.sql 2>/dev/null | sort); do run_file "sandbox/push/$(basename "$f")" "$f"; done

# Re-runnable: grants, cron, synthetic rates. Safe to run every time.
[ "$DRY_RUN" = 1 ] || for f in $(echo "$v3" | grep grants); do "${PSQL[@]}" -f "$f"; done
[ "$DRY_RUN" = 1 ] || "${PSQL[@]}" -f "$HERE/03-every-run.sql"
"${PSQL[@]}" -f "$HERE/04-smoke.sql"
