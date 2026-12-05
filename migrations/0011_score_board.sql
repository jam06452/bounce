-- Boards now rank the best match score (points), not the best rally.
-- The rally columns are kept as history but no longer read.
ALTER TABLE scores ADD COLUMN best_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scores ADD COLUMN score_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE teams ADD COLUMN best_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE teams ADD COLUMN score_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX scores_score_board ON scores (mode, best_score DESC, score_at ASC);
CREATE INDEX teams_score_board ON teams (mode, best_score DESC, score_at ASC, team ASC);
