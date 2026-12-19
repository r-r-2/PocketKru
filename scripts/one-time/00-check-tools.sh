#!/usr/bin/env bash
# Checks that everything the other scripts need is installed and logged in.
source "$(dirname "$0")/lib.sh"

say "Checking tools"
command -v node >/dev/null || die "Node.js 22+ is needed: https://nodejs.org"
node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' || die "Node.js 22 or newer is needed (you have $(node -v))."
ok "node $(node -v)"
command -v gh >/dev/null || die "GitHub CLI is needed: https://cli.github.com"
gh auth status >/dev/null 2>&1 || die "Run 'gh auth login' first."
ok "gh is logged in"
command -v jq >/dev/null || die "jq is needed (brew install jq / apt install jq)."
ok "jq"
[[ -d node_modules ]] || { say "Installing packages"; npm ci; }
ok "packages installed"

need CLOUDFLARE_API_TOKEN "Create one (README step 0), then export it or put it in scripts/one-time/.env."
need CLOUDFLARE_ACCOUNT_ID "Find it in the Cloudflare dashboard URL or on the Workers overview page."
npx wrangler whoami >/dev/null 2>&1 || die "Wrangler could not use your token. Check its permissions (README step 0)."
ok "Cloudflare token works"
say "All set. Next: ./scripts/one-time/01-github-secrets.sh"
