#!/usr/bin/env bash
# Optional: serves the app on your own domain (it must already be on your Cloudflare account).
# Adds the domain to wrangler.jsonc; the next deploy creates the DNS record and certificate.
source "$(dirname "$0")/lib.sh"
need APP_DOMAIN "For example pocketkru.app."

say "Custom domain $APP_DOMAIN"
if grep -q "\"pattern\": \"$APP_DOMAIN\"" wrangler.jsonc; then
  skip "already in wrangler.jsonc"
else
  node -e '
    const fs = require("fs");
    const f = "wrangler.jsonc";
    const src = fs.readFileSync(f, "utf8");
    const line = `  "routes": [{ "pattern": "${process.argv[1]}", "custom_domain": true }],\n`;
    fs.writeFileSync(f, src.replace(/(\n\s*"d1_databases")/, "\n" + line.trimEnd() + "$1"));
  ' "$APP_DOMAIN"
  ok "added to wrangler.jsonc (commit this change)"
fi
read -r -p "Deploy now so the domain goes live? [y/N] " yn
if [[ "$yn" =~ ^[Yy]$ ]]; then npm run build >/dev/null && npx wrangler deploy && ok "live at https://$APP_DOMAIN"; fi
say "Next: ./scripts/one-time/04-access.sh with APP_DOMAIN=$APP_DOMAIN"
