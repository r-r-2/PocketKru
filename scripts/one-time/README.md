# One-time setup

Run these once, in order, from the repo root. Each script checks first and skips
anything already done, so running one again is safe. CI never runs these.

## 0. The one dashboard step: a Cloudflare API token

Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token, with:

- Account · Workers Scripts · Edit
- Account · D1 · Edit
- Account · Access: Apps and Policies · Edit
- Zone · Workers Routes · Edit (only if you use your own domain)

Copy `.env.example` to `.env` in this folder (it is git-ignored) and fill it in:

    cp scripts/one-time/.env.example scripts/one-time/.env

## Steps

| Script | What it does |
|---|---|
| `00-check-tools.sh` | Checks node 22+, gh, jq, and that the token works |
| `01-github-secrets.sh` | Stores the token and account ID as GitHub secrets, creates the `production` environment |
| `02-create-d1.sh` | Creates the `pocketkru` D1 database and writes its ID into `wrangler.jsonc` (commit that change) |
| `03-first-deploy.sh` | Applies migrations and deploys once |
| `05-custom-domain.sh` | Optional: serves the app on your own domain (`APP_DOMAIN`) |
| `04-access.sh` | Locks the app to `ACCESS_EMAIL` with Cloudflare Access |

Run `05` before `04` if you use your own domain.

### 4b. Using the free workers.dev address instead
Access for `*.workers.dev` is switched on in the Worker's settings
(Workers & Pages → pocketkru → Settings → Domains & Routes → enable Cloudflare Access).
That is one more dashboard click, which is why a custom domain is the scripted path.

### First time using Zero Trust
If `04-access.sh` stops saying Zero Trust is not set up, open Zero Trust in the
dashboard once, choose a team name and the Free plan, then run it again.

After this, every merge to `main` deploys on its own.
