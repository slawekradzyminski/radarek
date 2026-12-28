-- Notices of phase 10 (docs/plan-powiadomienia.md). What is sent, and to whom: 0002_push.sql.
-- One row: a county is told once about an alert at a rank.
CREATE TABLE notices (
  alert TEXT NOT NULL,
  county TEXT NOT NULL,
  -- 2 and 3: IMGW level; 1: RCB, which has no levels; 9: the end of an air threat.
  rank INTEGER NOT NULL,
  -- new, raised, area, end, left (see worker/notices.ts)
  reason TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  date_only INTEGER NOT NULL,
  valid_from TEXT,
  valid_until TEXT,
  recorded_at TEXT NOT NULL,
  -- In force when recording began, so it would not have been sent.
  baseline INTEGER NOT NULL,
  PRIMARY KEY (alert, county, rank)
) WITHOUT ROWID;
CREATE INDEX notices_recorded ON notices (recorded_at);

-- A single row, so silence can be told from "nothing happened".
CREATE TABLE notices_run (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  since TEXT NOT NULL,
  last_run TEXT NOT NULL
);
