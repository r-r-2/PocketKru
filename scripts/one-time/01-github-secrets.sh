#!/usr/bin/env bash
# Stores the Cloudflare token and account ID as GitHub Actions secrets, and creates
# the "production" environment the deploy workflow uses.
source "$(dirname "$0")/lib.sh"
need CLOUDFLARE_API_TOKEN "README step 0."
need CLOUDFLARE_ACCOUNT_ID "README step 0."

repo="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
say "GitHub secrets for $repo"
gh secret set CLOUDFLARE_API_TOKEN --body "$CLOUDFLARE_API_TOKEN" >/dev/null && ok "CLOUDFLARE_API_TOKEN"
gh secret set CLOUDFLARE_ACCOUNT_ID --body "$CLOUDFLARE_ACCOUNT_ID" >/dev/null && ok "CLOUDFLARE_ACCOUNT_ID"
gh api -X PUT "repos/$repo/environments/production" >/dev/null && ok "production environment"
say "Next: ./scripts/one-time/02-create-d1.sh"
