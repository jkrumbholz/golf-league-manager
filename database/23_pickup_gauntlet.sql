-- The Gauntlet pickup format: four players, one Runner, three ordered Challengers.
-- Run this connected to the application database as the table owner, before deploying the API.

ALTER TABLE pickup_game DROP CONSTRAINT IF EXISTS pickup_game_format_check;

ALTER TABLE pickup_game ADD CONSTRAINT pickup_game_format_check CHECK (format IN (
    'stroke_play', 'best_ball', 'best_ball_match', 'oceans_6', 'oceans_11', 'scramble', 'gauntlet'
)) NOT VALID;

ALTER TABLE pickup_game
    ADD COLUMN IF NOT EXISTS gauntlet_runner_player_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS gauntlet_challenger_1_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS gauntlet_challenger_2_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS gauntlet_challenger_3_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL;
