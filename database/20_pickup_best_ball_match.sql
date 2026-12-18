-- Best Ball (Match Play) pickup format.
-- Run this connected to the application database as the table owner, before deploying the API.

ALTER TABLE pickup_game DROP CONSTRAINT IF EXISTS pickup_game_format_check;

ALTER TABLE pickup_game ADD CONSTRAINT pickup_game_format_check CHECK (format IN (
    'stroke_play', 'best_ball', 'best_ball_match', 'vegas', 'oceans_6', 'scramble'
));
