#!/usr/bin/env bash
# Uploads files listed in a TSV (<local file>\t<R2 key>\t<content type>) to the OTA bucket, in order.
# Usage: scripts/ota/r2-upload.sh <bucket> <uploads.tsv>
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, and wrangler on PATH.
set -euo pipefail
bucket="$1"
list="$2"
declare -A done_keys=()
while IFS=$'\t' read -r file key type; do
  [ -n "${file:-}" ] || continue
  [ -z "${done_keys[$key]:-}" ] || continue
  done_keys[$key]=1
  for attempt in 1 2 3 4; do
    if wrangler r2 object put "$bucket/$key" --file "$file" --content-type "$type" --remote >/dev/null; then
      echo "uploaded $key"; break
    fi
    [ "$attempt" = 4 ] && { echo "::error::Upload failed: $key"; exit 1; }
    sleep $((attempt * 3))
  done
done < "$list"
