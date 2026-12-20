# Architecture

## Overview

```
Phone (installed web app, works offline)
 ├─ timer engine (src/shared/engine.ts)      pure state machine, driven by timestamps
 ├─ screens (src/app/main.ts)                re-render on state change, patch timer text each tick
 ├─ localStorage                              active workout (pk.active), outbox (pk.outbox), last summary
 └─ sync on save / when online ──────────►  Cloudflare Worker (src/worker/index.ts)
                                               ├─ static assets from dist/ (Workers Assets)
                                               ├─ /api/* JSON API
                                               └─ D1 database "pocketkru"
                                             Cloudflare Access on /app and /api: only the owner
  Landing page (/), public ──── POST /interest ─►  same Worker, D1 table `interest`
```

One Worker, one deploy, one config file (`wrangler.jsonc`). No framework on the frontend:
plain TypeScript and template strings, bundled by Vite.

## Timer engine

- A plan (`plans/*.json`) becomes a flat **timeline** of phases (`buildTimeline`):
  warm-up → 10 Cindy work phases → shadowboxing work/rest/work/rest/work → cool-down.
- **State** stores where you are (`phaseIdx`), when that phase began (`phaseStart`),
  and status: `countdown | running | paused | done`.
- `tick(state, tl, now)` advances through any phases whose time has run out. Because it
  works from timestamps, a sleeping phone catches up exactly.
- Actions: `create`, `roundDone`, `skip`, `back`, `pause(reason)`, `resume` (3 s countdown),
  `restartRound`, `skipToSection`, `endWorkout`, `setRoundResult`, `setFeel`.
- EMOM "Round done" marks the reps done and rests until the minute ends. Intervals
  "Round done" ends the round and starts the rest.
- Pausing shifts `phaseStart` forward on resume, so paused time is never counted.
- Every action appends an `events` entry (audit trail) and updates `rounds`/`pauses`.

## Pages

| Path | Access | What |
|---|---|---|
| `/` | public | landing page (`index.html`, `src/landing/`), interest form opens on "I'd use this" |
| `/interest` | public | form endpoint, writes to `interest` |
| `/demo/` | public | the same app in demo mode (`demo/index.html`): a 3-minute taster (`?full` for the whole plan), no `/api` calls, keeps nothing in the browser (memory only), Done leads to `/#interest` |
| `/app/` | Cloudflare Access | the timer app (`app/index.html`, `src/app/`), installable, offline |
| `/api/*` | Cloudflare Access | workout API |

Vite builds all three pages (`vite.config.ts` inputs). The service worker is scoped to `/app/`.

## History

The start screen's month card opens History. It loads the current month only; an older month loads when its "‹ Month" button is tapped. Each row opens a read-only detail with Delete (asks first, needs a connection). Months and details are cached on the phone for offline viewing. The demo shows sample workouts from `src/app/sample.ts`, kept in memory.

## Analytics

Only the landing page and the demo are counted; the app at `/app` never is. They load Google Analytics 4 (`G-3J2FF3WMB8`, `src/landing/track.ts`) with consent for analytics and ad storage set to "denied", so GA sets no cookies and sends cookieless pings; Google signals and ad personalisation are off. Expect thinner, partly modelled numbers, and nothing from visitors whose ad blocker blocks Google's script. Events: page views, `demo_click`, `form_open`, `form_sent` (with `pay_model`, `would_use`), `demo_start`, `demo_finish`, `demo_interest` (with `plan`).

## App behaviour

- **Auto-pause:** `visibilitychange → hidden` and `pagehide` pause with reason `left_app`.
  A workout found running on reload resumes as paused at the last time the app was seen.
- **Screen awake:** Screen Wake Lock, re-requested when the app becomes visible again.
  If refused, a small notice says the screen may sleep. Works in iOS home-screen apps from iOS 18.4.
- **Sound:** WebAudio beeps, unlocked by the first tap (Start/Resume). Phase start, last 3 seconds, finish.
- **Offline:** a service worker (`public/sw.js`) caches the app shell, network first.
  `/api/*` is never cached.
- **Save:** Done → "Save workout" queues the payload in the outbox and tries to send it;
  the outbox retries on load and on the `online` event.

### Screens and design

| Screen | Card colour | Main button | Stick figure |
|---|---|---|---|
| Ready | paper `#F3EFE8` | Start workout | none |
| Countdown | phase colour | Cancel / Pause | none |
| Warm up | amber `#F6A623` | Pause | reaching stretch |
| Work, Cindy | orange `#F07030` | Round done | push-ups |
| Work, shadowboxing | orange | Round done | jabs |
| Rest | blue `#4A93D0` | I am ready | breathing arms |
| Cool down | lilac `#BBAAE0` | Pause | walking |
| Paused | grey `#C9CFD6` | Resume + skip list | waiting, foot tap |
| Done | green `#8BD16A` | Save workout | cheering, sparkles |

Every workout screen, top to bottom: session bar (4 segments, "8:22 of 29:30"), phase word +
round count, round dots for the current section, big timer (same position on every screen),
phase progress bar, content, "Next: …", main button with the figure standing on it, controls.
Navy `#13233A` text and frame, Jost font. Mockups: the PocketKru design canvas (J row).

## API

| Method | Path | Does |
|---|---|---|
| GET | `/api/health` | `{ ok, db }`, checks D1 is reachable and migrated |
| GET | `/api/plans` | plans bundled with this deploy |
| POST | `/api/sessions` | upsert one workout with its rounds, pauses, events (one `batch`) |
| GET | `/api/summary?plan_id=&month=YYYY-MM` | last session, a suggestion, days trained this month |
| GET | `/api/history?month=YYYY-MM` | that month's workouts newest first, its totals, and `prev`: the nearest earlier month with any |
| GET | `/api/sessions/:id` | one workout in full: times, paused time, every section's rounds, feel |
| DELETE | `/api/sessions/:id` | delete one workout: sets `deleted_at`, so every view hides it |
| POST | `/interest` | **public**: one answer from the landing page form (honeypot, 5 per visitor per day) |

`POST /api/sessions` also writes the plan's rows (`plans`, `plan_versions`, `plan_sections`,
`plan_targets`, `exercises`) on first use, with `ON CONFLICT DO NOTHING`.
Bad input returns `400 { error, problems[] }`.

## Database (D1)

One fact per row. See `migrations/0001_init.sql` for full comments.

| Table | One row is |
|---|---|
| `result_types`, `feel_types`, `section_kinds`, `exercise_categories`, `event_types` | lookup values (seeded) |
| `exercises` | an exercise |
| `plans`, `plan_versions`, `plan_sections`, `plan_targets` | a plan, a version, a section, a target per round |
| `sessions` | a workout (UTC times + `tz` + `utc_offset_min`) |
| `rounds` | one round of one section in one workout |
| `rep_logs` | reps actually counted (only when the counter is used) |
| `pauses` | one pause, `tap` or `left_app` |
| `events` | audit trail of every action |
| `interest` | one answer from the landing page form (email, pay model, price); `v_interest_summary` |

Views do all the derived work: `v_sessions` (local time, planned/active/paused seconds),
`v_rounds`, `v_exercise_rounds` (counted or estimated reps), `v_session_summary`,
`v_weekly_exercise`, `v_round_dropoff`.

## Tests

- **Unit** (`vitest`): engine behaviour with fixed timestamps; plan validation.
- **Schema** (`python3`, SQLite, foreign keys on): migration loads, sample session, views,
  constraints reject bad data, upserts are idempotent.
- **End-to-end** (`playwright`, Pixel-7-sized, Bangkok time zone, fake clock): full workout,
  auto-pause, reload, offline save then sync, API validation and idempotency. Runs against
  `wrangler dev` with a fresh local D1 in `.wrangler/e2e`.

## CI/CD

- `ci.yml` on pushes to `main` (and PRs): secret scan (gitleaks), `npm audit`, typecheck, unit, schema, build, e2e.
- `codeql.yml` on pushes to `main` and weekly: CodeQL security scan of the TypeScript and the workflows.
- `deploy.yml` after CI succeeds on `main`: `wrangler d1 migrations apply --remote`, then `wrangler deploy`.
- The Worker is reachable only on its custom domain: `workers_dev` and `preview_urls` are off in `wrangler.jsonc`, because both would reach the live database without Cloudflare Access.
- Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (set by `scripts/one-time/01-github-secrets.sh`).
- One-time setup is manual and scripted in `scripts/one-time/` (see its README).
