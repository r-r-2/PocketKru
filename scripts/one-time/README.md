# One-time setup

Run these once, in order, from the repo root. Each script checks first and skips
anything already done, so running one again is safe. CI never runs these.

## 0. Create a Cloudflare API token (dashboard)

Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token.

**Permissions (deploy-only, nothing else):**

- Account · Workers Scripts · Edit
- Account · D1 · Edit

**TTL:** 1 year. Note the expiry date (see "Refreshing the token" below).

Check you are in the right Cloudflare account before creating it.

Copy `.env.example` to `.env` in this folder (it is git-ignored) and fill in the
token and your account ID (the long string in the dashboard URL). Leave
`ACCESS_EMAIL` and `APP_DOMAIN` empty unless you use scripts 04 and 05.

    cp scripts/one-time/.env.example scripts/one-time/.env

## 1. Run the scripts

| Script | What it does |
|---|---|
| `00-check-tools.sh` | Checks node 22+, gh, jq, and that the token works |
| `01-github-secrets.sh` | Stores the token and account ID as GitHub secrets, creates the `production` environment |
| `02-create-d1.sh` | Creates the `pocketkru` D1 database and writes its ID into `wrangler.jsonc` |
| `03-first-deploy.sh` | Applies migrations and deploys once |

Then commit `wrangler.jsonc` (the database ID is not a secret) and push. From now on
every push to `main` that passes CI deploys on its own.

Before running, `npx wrangler whoami` shows which account the token belongs to.

## 2. Domain and Access (dashboard)

- **Custom domain:** Workers & Pages → pocketkru → Settings → Domains & Routes →
  Add → Custom domain (e.g. `pocketkru.example.com`). On the same page, disable
  **workers.dev** so nobody can reach the app around Access.
- **Access (only you can use the app):** Zero Trust → Access → Applications → Add →
  Self-hosted. Add **two** destinations on your custom domain: path `app` and path `api`.
  Policy: Allow, Include → Emails → your email. Leave `/` and `/interest` public: they are
  the landing page and its form. The first time, Zero Trust asks for a team name and plan:
  choose Free.

After the first automatic deploy, check the custom domain still opens.

### Scripted alternative

`05-custom-domain.sh` and `04-access.sh` do the same from the command line. They need
`APP_DOMAIN` and `ACCESS_EMAIL` in `.env`, and extra token permissions:
Zone · Workers Routes · Edit, Zone · Zone · Read, Zone · DNS · Edit (domain), and
Account · Access: Apps and Policies · Edit (Access).

## Refreshing the token

The token expires (1 year if you followed step 0). When it does, deploys from GitHub
fail with `Authentication error [code: 10000]`. The app keeps running; only new
deploys stop. Replace it a week or so before the expiry date:

1. Cloudflare → My Profile → API Tokens → **Create Token**, same two permissions,
   TTL 1 year. Copy it (it is shown only once).
2. Put it in GitHub:

       gh secret set CLOUDFLARE_API_TOKEN -R <owner>/pocketkru

   and paste the token when asked. Also update `scripts/one-time/.env` if you keep one.
3. Check it works: GitHub → Actions → **Deploy** → Run workflow, or push any commit.
4. Back in API Tokens, **delete the old token**.
5. Note the new expiry date.

To see when the current token expires: Cloudflare → My Profile → API Tokens, the
**Expires** column.

