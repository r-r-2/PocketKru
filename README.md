# PocketKru

A workout timer with a stick-figure kru in your pocket. Built for bodyweight
and Muay Thai conditioning at home: warm-up, an every-minute circuit,
shadowboxing rounds, cool-down. Flat poster colours, one per phase, so you can
read the screen from across the room.

- Big timer, round dots, and a bar for the whole session
- One Pause: restart the round, skip it, or skip ahead when you are tired
- Leaving the app (a call, a notification) pauses at that moment
- Works offline; workouts sync to your own database when you are online
- "Last time" and a suggestion for today

## How it is built

One Cloudflare Worker serves the app and a small API, with a D1 (SQLite) database.

    src/shared   timer engine (pure functions), plan and session shapes
    src/landing  the public landing page and interest form
    src/app      the installable web app (served at /app/)
    src/worker   API: /api/health, /api/plans, /api/sessions, /api/summary
    plans/       workout plans as JSON (add one, open a PR)
    migrations/  D1 schema, applied in order
    tests/       unit, schema and end-to-end tests

Time is stored in UTC with each workout's time zone, so history reads right
wherever you train. Nothing is hard-deleted.

## Run it locally

    npm ci
    npm run db:migrate:local
    npm run dev            # landing page at http://localhost:8787, app at /app/, demo at /demo/

## Tests

    npm run check          # typecheck, unit tests, schema test, build
    npx playwright install chromium
    npm run e2e            # full workouts in a phone-sized browser against a local Worker + D1

## Deploy your own

See [scripts/one-time/README.md](scripts/one-time/README.md). One Cloudflare
token, then a few scripts. After that, merges to `main` deploy through GitHub Actions.

## Add a plan

Add `plans/your-plan.json` (see `plans/cindy-muaythai.json`), list it in
`src/shared/plans.ts`, and `npm test` tells you exactly what is wrong if anything is.
To change a plan, bump its `version`; old workouts keep the version they used.

## Licence

MIT
