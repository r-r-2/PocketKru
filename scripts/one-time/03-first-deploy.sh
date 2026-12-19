#!/usr/bin/env bash
# Applies the migrations to the real database and deploys the Worker once,
# so it exists before Access is set up. After this, GitHub Actions deploys on every merge.
source "$(dirname "$0")/lib.sh"
need CLOUDFLARE_API_TOKEN "README step 0."
need CLOUDFLARE_ACCOUNT_ID "README step 0."
grep -q '00000000-0000-0000-0000-000000000000' wrangler.jsonc && die "Run 02-create-d1.sh first."

say "Migrations"
npx wrangler d1 migrations apply pocketkru --remote
ok "database is up to date"
say "Build and deploy"
npm run build >/dev/null
npx wrangler deploy
ok "deployed"
say "Next: ./scripts/one-time/04-access.sh (keeps the app private to you)"
