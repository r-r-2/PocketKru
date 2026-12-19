# Shared helpers for the one-time setup scripts. Not meant to be run directly.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/scripts/one-time"
cd "$ROOT"

# Values can come from your shell or from scripts/one-time/.env (git-ignored).
if [[ -f "$HERE/.env" ]]; then
  set -a; source "$HERE/.env"; set +a
fi

export WRANGLER_SEND_METRICS=false
export WRANGLER_HIDE_BANNER=true

say()  { printf '\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32mdone\033[0m %s\n' "$*"; }
skip() { printf '  \033[33mskip\033[0m %s\n' "$*"; }
die()  { printf '  \033[31mstop\033[0m %s\n' "$*" >&2; exit 1; }

need() {
  local name="$1" hint="$2"
  [[ -n "${!name:-}" ]] || die "$name is not set. $hint"
}

cf_api() {
  # cf_api METHOD PATH [JSON]
  need CLOUDFLARE_API_TOKEN "See scripts/one-time/README.md, step 0."
  local method="$1" path="$2" body="${3:-}"
  curl -fsS -X "$method" "https://api.cloudflare.com/client/v4$path" \
    -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: application/json' \
    ${body:+--data "$body"}
}
