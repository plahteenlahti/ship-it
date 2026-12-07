-- A signed-in player's Netlify profile picture, shown next to their name in
-- the world ranking. Empty for everyone who plays without signing in.
ALTER TABLE scores ADD COLUMN IF NOT EXISTS avatar text;
