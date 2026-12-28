-- Sending of the notices (docs/plan-powiadomienia.md, stages B and C).
ALTER TABLE notices ADD COLUMN end_assumed INTEGER NOT NULL DEFAULT 0;
-- 0: recorded only (see `worthSending` in worker/notices.ts).
ALTER TABLE notices ADD COLUMN send INTEGER NOT NULL DEFAULT 0;
-- When it was handed to the queue for everyone subscribed to the county.
ALTER TABLE notices ADD COLUMN queued_at TEXT;
CREATE INDEX notices_pending ON notices (recorded_at) WHERE send = 1 AND queued_at IS NULL;

-- One browser and its county. Nothing here says who it is.
CREATE TABLE subscriptions (
  -- SHA-256 of the endpoint: the queue and the logs carry only this.
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  county TEXT NOT NULL,
  created_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX subscriptions_county ON subscriptions (county);

-- How the sending of one alert at one rank went, in numbers only.
CREATE TABLE push_log (
  alert TEXT NOT NULL,
  rank INTEGER NOT NULL,
  at TEXT NOT NULL,
  queued INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  -- The browser is no longer subscribed; its row was deleted.
  gone INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  -- Over, or turned off, before it could be sent.
  dropped INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (alert, rank)
) WITHOUT ROWID;
CREATE INDEX push_log_at ON push_log (at);
