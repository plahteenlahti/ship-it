-- One row per human player per finished game. The leaderboard shows each
-- player's best row for a game length (8, 12 or 20 rounds).
CREATE TABLE IF NOT EXISTS scores (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player text NOT NULL,        -- sha256 hex of the browser's random id
  name text NOT NULL,
  tag text NOT NULL,           -- 3 characters derived from player, shown as "Name #TAG"
  rounds smallint NOT NULL,    -- 8, 12 or 20
  worth integer NOT NULL,
  credits integer NOT NULL,
  place smallint NOT NULL,     -- 1 = won that game
  humans smallint NOT NULL,
  bots smallint NOT NULL,
  room text NOT NULL,
  ended_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scores_board ON scores (rounds, worth DESC);
