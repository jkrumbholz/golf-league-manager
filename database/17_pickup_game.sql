-- Pick up games are one-day rounds outside league play.
-- Run this connected to the application database as the table owner, before deploying the API.

CREATE TABLE IF NOT EXISTS pickup_game (
    id                      SERIAL PRIMARY KEY,
    host_user_id            INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    play_date               DATE NOT NULL,
    format                  TEXT NOT NULL CHECK (format IN (
                                'stroke_play', 'best_ball', 'best_ball_match', 'vegas', 'oceans_6', 'scramble'
                            )),
    team_size               INTEGER NOT NULL DEFAULT 1 CHECK (team_size BETWEEN 1 AND 4),
    handicap_allowance      NUMERIC(5,1) NOT NULL DEFAULT 100,
    facility_id             INTEGER,
    course_configuration_id INTEGER,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pickup_game_host_idx ON pickup_game(host_user_id);
CREATE INDEX IF NOT EXISTS pickup_game_play_date_idx ON pickup_game(play_date);

CREATE TABLE IF NOT EXISTS pickup_round (
    id      SERIAL PRIMARY KEY,
    game_id INTEGER NOT NULL UNIQUE REFERENCES pickup_game(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pickup_round_tee_set (
    id                  SERIAL PRIMARY KEY,
    round_id            INTEGER NOT NULL REFERENCES pickup_round(id) ON DELETE CASCADE,
    platform_tee_set_id INTEGER NOT NULL,
    name                TEXT NOT NULL,
    hex_color_code      TEXT,
    ladder_order        INTEGER NOT NULL,
    UNIQUE (round_id, ladder_order),
    UNIQUE (round_id, platform_tee_set_id)
);

CREATE TABLE IF NOT EXISTS pickup_round_hole (
    id                      SERIAL PRIMARY KEY,
    round_id                INTEGER NOT NULL REFERENCES pickup_round(id) ON DELETE CASCADE,
    sequence                INTEGER NOT NULL,
    platform_hole_id        INTEGER NOT NULL,
    display_hole_number     INTEGER,
    par                     INTEGER NOT NULL,
    stroke_index            INTEGER,
    default_tee_set_id      INTEGER REFERENCES pickup_round_tee_set(id),
    UNIQUE (round_id, sequence)
);

CREATE TABLE IF NOT EXISTS pickup_player (
    id              SERIAL PRIMARY KEY,
    game_id         INTEGER NOT NULL REFERENCES pickup_game(id) ON DELETE CASCADE,
    user_id         INTEGER REFERENCES app_user(id) ON DELETE CASCADE,
    first_name      TEXT,
    last_name       TEXT,
    display_name    TEXT NOT NULL,
    handicap_index  NUMERIC(4,1) NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pickup_player_identity CHECK (
        (user_id IS NOT NULL AND first_name IS NULL AND last_name IS NULL)
        OR (user_id IS NULL AND first_name IS NOT NULL AND last_name IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS pickup_player_game_idx ON pickup_player(game_id);
CREATE UNIQUE INDEX IF NOT EXISTS pickup_player_user_idx
    ON pickup_player (game_id, user_id)
    WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS pickup_team (
    id          SERIAL PRIMARY KEY,
    game_id     INTEGER NOT NULL REFERENCES pickup_game(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pickup_team_game_idx ON pickup_team(game_id);

CREATE TABLE IF NOT EXISTS pickup_team_member (
    team_id   INTEGER NOT NULL REFERENCES pickup_team(id) ON DELETE CASCADE,
    player_id INTEGER NOT NULL UNIQUE REFERENCES pickup_player(id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, player_id)
);

CREATE TABLE IF NOT EXISTS pickup_group (
    id             SERIAL PRIMARY KEY,
    game_id        INTEGER NOT NULL REFERENCES pickup_game(id) ON DELETE CASCADE,
    tee_time       TIME,
    starting_hole  INTEGER NOT NULL DEFAULT 1 CHECK (starting_hole BETWEEN 1 AND 18),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pickup_group_game_idx ON pickup_group(game_id);

CREATE TABLE IF NOT EXISTS pickup_group_member (
    id          SERIAL PRIMARY KEY,
    group_id    INTEGER NOT NULL REFERENCES pickup_group(id) ON DELETE CASCADE,
    player_id   INTEGER REFERENCES pickup_player(id) ON DELETE CASCADE,
    team_id     INTEGER REFERENCES pickup_team(id) ON DELETE CASCADE,
    CONSTRAINT pickup_group_member_owner CHECK (
        (player_id IS NOT NULL AND team_id IS NULL)
        OR (player_id IS NULL AND team_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS pickup_group_member_player_idx
    ON pickup_group_member (player_id)
    WHERE player_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pickup_group_member_team_idx
    ON pickup_group_member (team_id)
    WHERE team_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS pickup_score (
    id                  SERIAL PRIMARY KEY,
    round_id            INTEGER NOT NULL REFERENCES pickup_round(id) ON DELETE CASCADE,
    sequence            INTEGER NOT NULL,
    player_id           INTEGER REFERENCES pickup_player(id) ON DELETE CASCADE,
    team_id             INTEGER REFERENCES pickup_team(id) ON DELETE CASCADE,
    gross               INTEGER,
    kept                BOOLEAN,
    updated_by_user_id  INTEGER REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pickup_score_owner CHECK (
        (player_id IS NOT NULL AND team_id IS NULL)
        OR (player_id IS NULL AND team_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS pickup_score_player_hole_idx
    ON pickup_score (round_id, sequence, player_id)
    WHERE player_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pickup_score_team_hole_idx
    ON pickup_score (round_id, sequence, team_id)
    WHERE team_id IS NOT NULL;

DO $$
BEGIN
  IF current_database() = 'dev_golfleaguemanager' THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO golfleaguemanagerdev';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO golfleaguemanagerdev';
  ELSIF current_database() = 'prod_golfleaguemanager' THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO golfleaguemanagerprod';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO golfleaguemanagerprod';
  ELSE
    RAISE EXCEPTION 'Connect to dev_golfleaguemanager or prod_golfleaguemanager before running this script';
  END IF;
END $$;
