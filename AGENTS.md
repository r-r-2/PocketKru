# AGENTS.md

Guidance for AI coding agents (and humans) working on PocketKru.
Read this first, then `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.

## What this is

PocketKru is a personal workout timer for bodyweight and Muay Thai conditioning,
installable on a phone. One Cloudflare Worker serves the web app and a small JSON
API; workouts are stored in Cloudflare D1 (SQLite). Open source, MIT.

## Commands

```bash
npm ci                     # install
npm run dev                # build the app, run Worker + local D1 at http://localhost:8787
npm run db:migrate:local   # apply migrations to the local D1
npm run typecheck          # app and worker TypeScript
npm test                   # unit tests (vitest): engine, plans
npm run test:schema        # migrations on SQLite with foreign keys on (python3)
npm run build              # vite build to dist/
npm run check              # all of the above except e2e
npx playwright install chromium && npm run e2e   # end-to-end, phone-sized, against a fresh local D1
```

Run `npm run check` and `npm run e2e` before saying work is done. CI runs the same.
CI also runs `npm audit --audit-level=high` and a gitleaks secret scan; CodeQL scans every push
to `main` (results in the Security tab). Fix findings rather than silencing them.

## Map

| Path | What lives there |
|---|---|
| `src/shared/engine.ts` | Timer engine. Pure functions `(state, timeline, now) → state`. No DOM, no storage, no clock. |
| `src/shared/plan.ts` | Plan types and `validatePlan` (returns readable error strings). |
| `src/shared/plans.ts` | The list of bundled plans. New plan files must be imported here. |
| `src/shared/session.ts` | Payload sent to the API, and `validatePayload`. Shared by app and Worker. |
| `index.html`, `src/landing/` | Public landing page and the interest form. |
| `demo/index.html` | Public demo: the same app code in demo mode (`DEMO` in `src/app/main.ts`, `tasterPlan()` in `src/shared/plans.ts`). |
| `app/index.html`, `src/app/` | The timer app (served at `/app/`): `main.ts` (screens and taps), `figures.ts` (stick figures, icons), `device.ts` (wake lock, sound), `store.ts` (local save, outbox, sync), `styles.css`. |
| `src/worker/index.ts` | Worker: serves `dist/`, `/api/*` and the public `POST /interest`. |
| `src/shared/interest.ts` | Interest form shape and validation. |
| `src/shared/history.ts` | History and workout-detail shapes, shared by the Worker and the app. |
| `src/app/sample.ts` | Sample history for the demo (memory only). |
| `plans/*.json` | Workout plans. |
| `migrations/NNNN_*.sql` | D1 schema, applied in order by Wrangler. |
| `tests/unit`, `tests/schema`, `tests/e2e` | Tests by level. |
| `scripts/one-time/` | Manual setup scripts. Never called from CI. |
| `.github/workflows/` | `ci.yml` (checks, e2e, preview), `deploy.yml` (migrate, then deploy). |

## Rules

**Engine**
- Keep it pure. Every action takes `now` as an argument. Never call `Date.now()` inside `src/shared`.
- Time comes from timestamps (`phaseStart`, `pausedAt`), never from counting ticks.
- Every new user action gets a unit test in `tests/unit/engine.test.ts`.

**Data**
- Store facts only. Anything derivable (scores, durations, local time, estimated reps) belongs in a view.
- All timestamps are UTC unix milliseconds in columns ending `_at`. Durations end `_s`.
- Never hard-delete. Sessions use `deleted_at`. Foreign keys are `ON DELETE RESTRICT`.
- Never edit an applied migration. Add a new file `migrations/000N_what.sql`. Migrations must
  only add (new tables, columns with defaults, views), so the old Worker keeps working while
  they apply. Table rebuilds start with `PRAGMA defer_foreign_keys = on`.
- Lists that may grow are lookup tables (`result_types`, `event_types`, …), not `CHECK`s.
- Worker writes go through `env.DB.batch()` (D1 rejects `BEGIN`/`COMMIT`). Writes are
  idempotent upserts: the row with the newer `updated_at` wins; events use `ON CONFLICT DO NOTHING`.
- If you change a type in `session.ts`, update `validatePayload`, the Worker insert, and the migration together.

**Plans**
- A plan change bumps `version`. Never change an existing version's meaning: old sessions point at it.
- `npm test` validates every plan; fix the reported line rather than loosening the validator.

**Access**
- `/`, `/demo` and `/interest` are public; the demo must never call `/api`; `/app` and `/api` are behind Cloudflare Access. Never put
  workout data or anything private on a public path.

**App**
- Save to the phone first (`store.ts`), sync after. A failed sync must never lose a workout.
- Leaving the app pauses the workout (`left_app`). Don't change this without the owner's say.
- Copy is plain, active and short ("Round done", "Skip to Shadowboxing"). Sentence case.
- Respect `prefers-reduced-motion`. Keep tap targets at least 44px.
- Design reference: phase colours warm-up amber, work orange, rest blue, cool-down lilac,
  paused grey, done green; navy text on flat colour cards; Jost type. See `docs/ARCHITECTURE.md`.

**Open source hygiene**
- No secrets, account IDs, personal data or workout data in the repo. Secrets live in GitHub
  secrets and `wrangler secret`. `scripts/one-time/.env` is git-ignored.
- The D1 `database_id` in `wrangler.jsonc` is not a secret and is committed.
- Deploys use one Cloudflare token (Workers Scripts + D1 edit, 1-year expiry) stored as the
  `CLOUDFLARE_API_TOKEN` GitHub secret. If deploys fail with `Authentication error [code: 10000]`,
  the token has likely expired: see "Refreshing the token" in `scripts/one-time/README.md`.

**Git**
- Small focused commits with plain messages. Don't commit or push without the owner's go-ahead.
- Don't add co-author or session-link trailers to commit messages.

## Scope

v1 (this release): timer, plans from JSON, local save + sync, history summary, auto-pause.
Phase 2 (not started): Hevy integration (copy text, then API push), in-app plan editor,
history screen, progression rule tuning. See `docs/DECISIONS.md` for what is settled and open.
