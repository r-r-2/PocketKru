-- Migration 0002: answers from the public "Would you pay for PocketKru?" form.
-- Additive only. Not linked to workout data.

-- One row = one submitted answer.
CREATE TABLE interest (
  id           TEXT PRIMARY KEY,                -- random id from the Worker
  created_at   INTEGER NOT NULL,                -- UTC unix ms
  would_use    TEXT NOT NULL CHECK (would_use IN ('yes','maybe','looking')),
  pay_model    TEXT NOT NULL CHECK (pay_model IN ('free','one_time','monthly')),
  price_usd    REAL CHECK (price_usd IS NULL OR (price_usd >= 0 AND price_usd <= 1000)),
  price_other  TEXT CHECK (price_other IS NULL OR length(price_other) <= 100),
  worth_it     TEXT CHECK (worth_it IS NULL OR length(worth_it) <= 1000),
  email        TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  country      TEXT,                            -- from Cloudflare, two letters, may be null
  client_key   TEXT NOT NULL                    -- SHA-256 of IP + day, only for rate limiting
) STRICT;
CREATE INDEX interest_by_client ON interest (client_key, created_at);
CREATE INDEX interest_by_email  ON interest (email);

-- Summary for reading the results.
CREATE VIEW v_interest_summary AS
SELECT pay_model,
       COUNT(*)                     AS answers,
       SUM(would_use = 'yes')       AS would_use_yes,
       ROUND(AVG(price_usd), 2)     AS avg_price_usd,
       MIN(price_usd)               AS min_price_usd,
       MAX(price_usd)               AS max_price_usd
FROM interest
GROUP BY pay_model;
