#!/usr/bin/env bash
# Puts Cloudflare Access in front of the app so only your email can open it.
#
# Needs: ACCESS_EMAIL (who may sign in) and APP_DOMAIN (where the app lives).
# APP_DOMAIN must be a domain on your Cloudflare account, e.g. pocketkru.app
# (run 05-custom-domain.sh first). For the free *.workers.dev address, Access is
# switched on in the Worker's settings instead (README, step 4b).
source "$(dirname "$0")/lib.sh"
need CLOUDFLARE_ACCOUNT_ID "README step 0."
need ACCESS_EMAIL "The email you will sign in with."
need APP_DOMAIN "For example pocketkru.app."

acct="/accounts/$CLOUDFLARE_ACCOUNT_ID"
say "Cloudflare Access for $APP_DOMAIN"

if ! cf_api GET "$acct/access/organizations" | jq -e '.result.auth_domain' >/dev/null 2>&1; then
  die "Zero Trust is not set up on this account yet. Open dash.cloudflare.com > Zero Trust once, pick a team name and the Free plan, then run this again."
fi

existing="$(cf_api GET "$acct/access/apps" | jq -r --arg d "$APP_DOMAIN" '.result[] | select(.domain == $d) | .id' | head -1)"
if [[ -n "$existing" ]]; then
  skip "an Access app for $APP_DOMAIN already exists ($existing)"
  exit 0
fi

body="$(jq -n --arg d "$APP_DOMAIN" --arg e "$ACCESS_EMAIL" '{
  name: "PocketKru", domain: $d, type: "self_hosted", session_duration: "720h",
  app_launcher_visible: false,
  policies: [{ name: "Only me", decision: "allow", include: [{ email: { email: $e } }] }]
}')"
cf_api POST "$acct/access/apps" "$body" | jq -e '.success' >/dev/null || die "Cloudflare refused the request. Check the token has Access: Apps and Policies (Edit)."
ok "only $ACCESS_EMAIL can open https://$APP_DOMAIN (sign-in lasts 30 days)"
