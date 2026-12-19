-- Migration 0001: initial schema for the workout timer (Cloudflare D1 / SQLite).
--
-- Principles
--   * One grain per table; each table says what one row is.
--   * Store facts only. Anything that can be worked out (scores, durations,
--     estimated reps, local time) is worked out in the views at the end,
--     so stored data can never disagree with itself.
--   * Time is UTC unix milliseconds (_at). Each session keeps its time zone
--     and UTC offset so local time can always be shown and grouped.
--   * Lists that may grow live in small lookup tables; fixed lists use CHECK.
--   * Nothing is hard-deleted: sessions get deleted_at. Foreign keys are
--     ON DELETE RESTRICT so a delete can never cascade away history.
--   * IDs are ULIDs created on the phone (offline-safe, time-sortable).
--   * Writes from the Worker go through env.DB.batch() so a session and its
--     rounds save in one transaction; sync uses INSERT ... ON CONFLICT upserts.
--   * The events table is an audit trail of taps and phase changes. The other
--     tables are the source of truth.

------------------------------------------------------------------------
-- Lookup tables
------------------------------------------------------------------------

-- One row = one way a round can end up.
CREATE TABLE result_types (
  code   TEXT PRIMARY KEY,
  score  REAL NOT NULL,            -- share of the round completed
  sort   INTEGER NOT NULL
) STRICT;

-- One row = one end-of-workout feeling.
CREATE TABLE feel_types (
  code   TEXT PRIMARY KEY,
  score  INTEGER NOT NULL,         -- 1 easy ... 4 wrecked
  sort   INTEGER NOT NULL
) STRICT;

-- One row = one kind of section a plan can contain.
CREATE TABLE section_kinds (
  code   TEXT PRIMARY KEY,
  label  TEXT NOT NULL
) STRICT;

-- One row = one exercise category.
CREATE TABLE exercise_categories (
  code   TEXT PRIMARY KEY,
  label  TEXT NOT NULL
) STRICT;

-- One row = one kind of app event.
CREATE TABLE event_types (
  code   TEXT PRIMARY KEY,
  label  TEXT NOT NULL
) STRICT;

------------------------------------------------------------------------
-- Reference tables
------------------------------------------------------------------------

-- One row = one exercise you ever do.
CREATE TABLE exercises (
  id               TEXT PRIMARY KEY,          -- 'pushup', 'backpack_row'
  name             TEXT NOT NULL,             -- 'Push-ups'
  category         TEXT NOT NULL REFERENCES exercise_categories(code) ON DELETE RESTRICT,
  unit             TEXT NOT NULL CHECK (unit IN ('reps','seconds')),
  equipment        TEXT                       -- NULL, 'backpack'
) STRICT;

-- One row = one plan.
CREATE TABLE plans (
  id          TEXT PRIMARY KEY,               -- 'cindy-muaythai'
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
) STRICT;

-- One row = one version of a plan. Editing a plan adds a version.
CREATE TABLE plan_versions (
  plan_id     TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  version     INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  source_json TEXT NOT NULL CHECK (json_valid(source_json)),  -- the plan file exactly as pushed
  PRIMARY KEY (plan_id, version)
) STRICT;

-- One row = one section of a plan version (written from source_json on deploy).
CREATE TABLE plan_sections (
  plan_id     TEXT NOT NULL,
  version     INTEGER NOT NULL,
  section_idx INTEGER NOT NULL,               -- 0, 1, 2 ...
  name        TEXT NOT NULL,                  -- 'Cindy'
  kind        TEXT NOT NULL REFERENCES section_kinds(code) ON DELETE RESTRICT,
  rounds      INTEGER NOT NULL CHECK (rounds >= 1),
  work_s      INTEGER NOT NULL CHECK (work_s > 0),   -- 60 for EMOM, 150 for shadowboxing
  rest_s      INTEGER NOT NULL DEFAULT 0 CHECK (rest_s >= 0),  -- rest between rounds
  PRIMARY KEY (plan_id, version, section_idx),
  FOREIGN KEY (plan_id, version) REFERENCES plan_versions(plan_id, version) ON DELETE RESTRICT
) STRICT;

-- One row = one exercise target inside a section, per round.
CREATE TABLE plan_targets (
  plan_id      TEXT NOT NULL,
  version      INTEGER NOT NULL,
  section_idx  INTEGER NOT NULL,
  exercise_id  TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
  target_reps  INTEGER CHECK (target_reps > 0),
  target_s     INTEGER CHECK (target_s > 0),
  CHECK (target_reps IS NOT NULL OR target_s IS NOT NULL),
  PRIMARY KEY (plan_id, version, section_idx, exercise_id),
  FOREIGN KEY (plan_id, version, section_idx)
    REFERENCES plan_sections(plan_id, version, section_idx) ON DELETE RESTRICT
) STRICT;

------------------------------------------------------------------------
-- What happened
------------------------------------------------------------------------

-- One row = one workout.
CREATE TABLE sessions (
  id              TEXT PRIMARY KEY,           -- ULID from the phone
  plan_id         TEXT NOT NULL,
  plan_version    INTEGER NOT NULL,
  started_at      INTEGER NOT NULL,
  ended_at        INTEGER CHECK (ended_at IS NULL OR ended_at >= started_at),
  tz              TEXT NOT NULL,              -- 'Asia/Bangkok'
  utc_offset_min  INTEGER NOT NULL,           -- 420 Bangkok, 330 India, at start
  status          TEXT NOT NULL CHECK (status IN
                    ('in_progress','completed','ended_early','abandoned')),
  feel            TEXT REFERENCES feel_types(code) ON DELETE RESTRICT,
  note            TEXT,
  app_version     TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,           -- sync: newer copy wins
  deleted_at      INTEGER,
  FOREIGN KEY (plan_id, plan_version) REFERENCES plan_versions(plan_id, version) ON DELETE RESTRICT
) STRICT;
CREATE INDEX sessions_by_start      ON sessions (started_at);
CREATE INDEX sessions_by_plan_start ON sessions (plan_id, started_at);

-- One row = one round of one section in one workout
-- (warm-up and cool-down are one round each).
CREATE TABLE rounds (
  session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
  section_idx  INTEGER NOT NULL,
  round        INTEGER NOT NULL CHECK (round >= 1),
  started_at   INTEGER,
  ended_at     INTEGER CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at),
  result       TEXT NOT NULL REFERENCES result_types(code) ON DELETE RESTRICT,
  ended_by     TEXT CHECK (ended_by IN ('timer','round_done','skip','end_workout')),
  restarts     INTEGER NOT NULL DEFAULT 0 CHECK (restarts >= 0),
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (session_id, section_idx, round)
) STRICT;

-- One row = reps or seconds you actually counted for one exercise in one round.
-- Only written when you use the reps counter; otherwise the views estimate
-- from the plan target and the round result.
CREATE TABLE rep_logs (
  session_id   TEXT NOT NULL,
  section_idx  INTEGER NOT NULL,
  round        INTEGER NOT NULL,
  exercise_id  TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
  done_reps    INTEGER CHECK (done_reps >= 0),
  done_s       INTEGER CHECK (done_s >= 0),
  updated_at   INTEGER NOT NULL,
  CHECK (done_reps IS NOT NULL OR done_s IS NOT NULL),
  PRIMARY KEY (session_id, section_idx, round, exercise_id),
  FOREIGN KEY (session_id, section_idx, round)
    REFERENCES rounds(session_id, section_idx, round) ON DELETE RESTRICT
) STRICT;
CREATE INDEX rep_logs_by_exercise ON rep_logs (exercise_id);

-- One row = one pause, tapped or automatic when you left the app.
CREATE TABLE pauses (
  session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
  started_at   INTEGER NOT NULL,
  ended_at     INTEGER CHECK (ended_at IS NULL OR ended_at >= started_at),
  reason       TEXT NOT NULL CHECK (reason IN ('tap','left_app')),
  section_idx  INTEGER,
  round        INTEGER,
  PRIMARY KEY (session_id, started_at)
) STRICT;

-- One row = one thing the app saw happen. Audit trail, append-only.
CREATE TABLE events (
  id           TEXT PRIMARY KEY,              -- ULID; re-sending is a no-op
  session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
  at           INTEGER NOT NULL,
  type         TEXT NOT NULL REFERENCES event_types(code) ON DELETE RESTRICT,
  section_idx  INTEGER,
  round        INTEGER,
  payload      TEXT CHECK (payload IS NULL OR json_valid(payload))
) STRICT;
CREATE INDEX events_by_session ON events (session_id, at);

------------------------------------------------------------------------
-- Lookup data
------------------------------------------------------------------------

INSERT INTO result_types (code, score, sort) VALUES
  ('full', 1.0, 1), ('most', 0.75, 2), ('half', 0.5, 3), ('skipped', 0.0, 4);

INSERT INTO feel_types (code, score, sort) VALUES
  ('easy', 1, 1), ('good', 2, 2), ('hard', 3, 3), ('wrecked', 4, 4);

INSERT INTO section_kinds (code, label) VALUES
  ('warmup', 'Warm up'), ('emom', 'Every minute on the minute'),
  ('intervals', 'Work and rest intervals'), ('cooldown', 'Cool down');

INSERT INTO exercise_categories (code, label) VALUES
  ('push','Push'), ('pull','Pull'), ('legs','Legs'), ('core','Core'),
  ('cardio','Cardio'), ('skill','Skill'), ('mobility','Mobility');

INSERT INTO event_types (code, label) VALUES
  ('start','Workout started'), ('phase_start','Phase started'),
  ('round_done','Round done tapped'), ('skip','Skipped'), ('back','Went back'),
  ('restart_round','Round restarted'), ('pause','Paused'), ('resume','Resumed'),
  ('left_app','Left the app'), ('returned','Came back to the app'),
  ('finish','Workout finished'), ('feel_set','Feel chosen'),
  ('round_edited','Round result changed');

------------------------------------------------------------------------
-- Views: everything worked out from the facts above
------------------------------------------------------------------------

-- One row per live workout, with local time and durations.
CREATE VIEW v_sessions AS
SELECT s.*,
       datetime(s.started_at/1000 + s.utc_offset_min*60, 'unixepoch')                 AS local_start,
       date(s.started_at/1000 + s.utc_offset_min*60, 'unixepoch')                     AS local_date,
       strftime('%G-W%V', s.started_at/1000 + s.utc_offset_min*60, 'unixepoch')       AS local_week,
       CAST(strftime('%u', s.started_at/1000 + s.utc_offset_min*60, 'unixepoch') AS INTEGER) AS weekday,
       CAST(strftime('%H', s.started_at/1000 + s.utc_offset_min*60, 'unixepoch') AS INTEGER) AS local_hour,
       ft.score                                                                     AS feel_score,
       (SELECT SUM(ps.rounds * ps.work_s + (ps.rounds - 1) * ps.rest_s)
          FROM plan_sections ps
         WHERE ps.plan_id = s.plan_id AND ps.version = s.plan_version)              AS planned_s,
       COALESCE((SELECT SUM(p.ended_at - p.started_at) FROM pauses p
                  WHERE p.session_id = s.id AND p.ended_at IS NOT NULL), 0) / 1000  AS paused_s,
       CASE WHEN s.ended_at IS NULL THEN NULL ELSE
         (s.ended_at - s.started_at) / 1000
         - COALESCE((SELECT SUM(p.ended_at - p.started_at) FROM pauses p
                      WHERE p.session_id = s.id AND p.ended_at IS NOT NULL), 0) / 1000
       END                                                                          AS active_s
FROM sessions s
LEFT JOIN feel_types ft ON ft.code = s.feel
WHERE s.deleted_at IS NULL;

-- One row per round, with its section, score and planned length.
CREATE VIEW v_rounds AS
SELECT r.*, s.plan_id, s.plan_version, s.local_date, s.local_week,
       ps.name AS section_name, ps.kind AS section_kind, ps.work_s AS planned_s,
       rt.score AS result_score,
       CASE WHEN r.ended_at IS NULL OR r.started_at IS NULL THEN NULL
            ELSE (r.ended_at - r.started_at) / 1000 END AS elapsed_s
FROM rounds r
JOIN v_sessions s     ON s.id = r.session_id
JOIN plan_sections ps ON ps.plan_id = s.plan_id AND ps.version = s.plan_version
                     AND ps.section_idx = r.section_idx
JOIN result_types rt  ON rt.code = r.result;

-- One row per exercise per round: counted where you logged it,
-- otherwise the plan target scaled by the round result.
CREATE VIEW v_exercise_rounds AS
SELECT vr.session_id, vr.local_date, vr.local_week, vr.section_idx, vr.round,
       pt.exercise_id, e.category,
       pt.target_reps, pt.target_s,
       rl.done_reps, rl.done_s,
       COALESCE(rl.done_reps, pt.target_reps * vr.result_score) AS reps,
       COALESCE(rl.done_s,    pt.target_s    * vr.result_score) AS seconds,
       (rl.session_id IS NULL)                                  AS is_estimate
FROM v_rounds vr
JOIN plan_targets pt ON pt.plan_id = vr.plan_id AND pt.version = vr.plan_version
                    AND pt.section_idx = vr.section_idx
JOIN exercises e     ON e.id = pt.exercise_id
LEFT JOIN rep_logs rl ON rl.session_id = vr.session_id AND rl.section_idx = vr.section_idx
                     AND rl.round = vr.round AND rl.exercise_id = pt.exercise_id;

-- One row per workout: the summary line.
CREATE VIEW v_session_summary AS
SELECT s.id, s.local_start, s.local_date, s.local_week, s.weekday, s.local_hour,
       s.plan_id, s.plan_version, s.status, s.feel, s.feel_score,
       s.planned_s, s.active_s, s.paused_s,
       COUNT(vr.round)                         AS rounds_total,
       SUM(vr.result = 'full')                 AS rounds_full,
       SUM(vr.result = 'skipped')              AS rounds_skipped,
       ROUND(AVG(vr.result_score), 3)          AS completion
FROM v_sessions s
LEFT JOIN v_rounds vr ON vr.session_id = s.id
GROUP BY s.id;

-- One row per week per exercise: volume over time.
CREATE VIEW v_weekly_exercise AS
SELECT local_week, exercise_id, category,
       ROUND(SUM(reps), 1)        AS reps,
       SUM(seconds)               AS seconds,
       COUNT(DISTINCT session_id) AS sessions,
       MAX(is_estimate)           AS includes_estimates
FROM v_exercise_rounds
GROUP BY local_week, exercise_id;

-- One row per plan, section and round number: where you tend to fade.
CREATE VIEW v_round_dropoff AS
SELECT plan_id, section_idx, section_name, round,
       COUNT(*)                    AS times_done,
       ROUND(AVG(result_score), 3) AS avg_score,
       SUM(result = 'skipped')     AS times_skipped
FROM v_rounds
GROUP BY plan_id, section_idx, round;
