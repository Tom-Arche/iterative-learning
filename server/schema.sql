-- Database for live Ossa runs on streetai.org (Cloudflare D1, bound as OSSA_DB).
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  world INTEGER NOT NULL,
  days INTEGER NOT NULL,
  quiz_every INTEGER NOT NULL,
  protocol TEXT,
  model TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  notebook TEXT,
  findings TEXT,
  scorecard TEXT,
  quizzes TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS events (
  run_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (run_id, n)
);
