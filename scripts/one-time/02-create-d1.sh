#!/usr/bin/env bash
# Creates the D1 database (if it does not exist yet) and writes its ID into wrangler.jsonc.
source "$(dirname "$0")/lib.sh"
need CLOUDFLARE_API_TOKEN "README step 0."
need CLOUDFLARE_ACCOUNT_ID "README step 0."

say "D1 database 'pocketkru'"
id="$(npx wrangler d1 list --json | jq -r '.[] | select(.name == "pocketkru") | .uuid')"
if [[ -n "$id" ]]; then
  skip "already exists ($id)"
else
  npx wrangler d1 create pocketkru >/dev/null
  id="$(npx wrangler d1 list --json | jq -r '.[] | select(.name == "pocketkru") | .uuid')"
  [[ -n "$id" ]] || die "Created, but could not read its ID back. Run 'npx wrangler d1 list'."
  ok "created ($id)"
fi

placeholder='00000000-0000-0000-0000-000000000000'
if grep -q "$placeholder" wrangler.jsonc; then
  sed -i.bak "s/$placeholder/$id/" wrangler.jsonc && rm wrangler.jsonc.bak
  ok "wrote the ID into wrangler.jsonc (commit this change; the ID is not a secret)"
elif grep -q "$id" wrangler.jsonc; then
  skip "wrangler.jsonc already has this ID"
else
  die "wrangler.jsonc has a different database_id. Fix it by hand to: $id"
fi
say "Next: ./scripts/one-time/03-first-deploy.sh"
