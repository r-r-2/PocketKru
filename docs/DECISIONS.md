# Decisions

Short records of what was chosen and why. Add new ones at the end; don't rewrite old ones,
mark them superseded instead.

## Settled

1. **Installable web app, not native.** Fast to build and change, works on iPhone and Android,
   free to host. Native (Expo) stays an option if sound with the screen locked becomes a must.
2. **Cloudflare Workers + static assets + D1.** One deploy, one config, generous free tier
   (D1: 100k rows written and 5M read per day). Chosen over Pages (Cloudflare steers new
   projects to Workers), Airtable (1,000 API calls/month on free, needs a backend anyway) and Railway.
3. **Cloudflare Access for privacy.** No auth code in the app. Forks configure their own.
4. **Engine is pure and timestamp-based.** Testable, replayable, survives throttling and sleep.
5. **Auto-pause when leaving the app.** Phone calls and notifications must not cost rounds.
   A quick song change also pauses; that trade-off was accepted.
6. **One Pause button.** "Take a break" was merged into Pause; the pause screen offers
   restart round, skip round, skip to a later section, end and log.
7. **Save locally first, sync after.** The gym may have no signal.
8. **UTC storage, local display.** Each session keeps `tz` and `utc_offset_min` so history
   reads right after travel.
9. **Facts in tables, derived values in views.** Lookup tables over CHECKs for growing lists.
   Soft delete only. `ON DELETE RESTRICT`. Additive migrations only.
10. **Plans are versioned JSON in the repo** (v1). New plans arrive by PR.
11. **Log by exception.** Every round defaults to full; only partial or skipped rounds need a tap.
12. **Design:** flat poster cards, one colour per phase, navy text, Jost, a stick-figure kru.
    No arrows or decoration that carries no meaning. Success is green; paused is grey.
13. **Name:** PocketKru ("kru" is a Muay Thai trainer).
14. **Hevy moves to phase 2.** v1 has no Hevy code or columns; `0002_hevy.sql` will add them.

## Open

- **Progression rule.** Current: all rounds full and felt easy/good → suggest a harder plan;
  otherwise aim for one more full round in the weakest section. Not confirmed by the owner.
- **Lock-screen behaviour on a real iPhone** (sound, auto-pause on calls/Siri) is untested.
- **D1 support for `STRICT` tables and `%G-W%V` week format** is assumed; first remote
  migration will confirm.
- **Hevy API auth** (API key vs OAuth) differs between third-party docs; check Hevy's own docs in phase 2.
