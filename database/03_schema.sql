-- League manager tables. Course, hole, and tee records stay in the platform
-- database. This schema stores platform ids only.
--
-- Run once against dev_golfleaguemanager and once against prod_golfleaguemanager,
-- after 02_create_users.sql. Do not run this from the application.
--
-- Playing handicaps use Handicap Index directly because the platform API does
-- not store slope or course rating. A plus index is stored as a negative
-- number and shown with a plus sign. A card of 9 holes or fewer uses half
-- that index, rounded. An event allowance then scales the strokes. Scramble
-- and alternate shot apply their percentage blends to those playing handicaps.
-- An 18-hole card uses the full index before the allowance.
-- Modified Tri-Play is not included. Payout rows are entered by hand.

CREATE TABLE app_user (
    id                  SERIAL PRIMARY KEY,
    -- Null until the player opens their setup link and chooses a login.
    username            TEXT UNIQUE,
    password_hash       TEXT,
    first_name          TEXT NOT NULL,
    last_name           TEXT NOT NULL,
    display_name        TEXT NOT NULL,
    -- Name as copied from GHIN, when a nickname would miss the handicap paste.
    ghin_name           TEXT,
    handicap_index      NUMERIC(4,1) NOT NULL DEFAULT 0,
    profile_picture_url TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_session (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX user_session_user_id_idx ON user_session(user_id);

-- One-time links an organizer copies and sends. Setup chooses the first
-- username and password. Reset replaces a forgotten password. Both expire.
CREATE TABLE account_link (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    purpose     TEXT NOT NULL CHECK (purpose IN ('setup', 'reset')),
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX account_link_user_id_idx ON account_link(user_id);

CREATE TABLE league (
    id                  SERIAL PRIMARY KEY,
    name                TEXT NOT NULL,
    description         TEXT,
    logo_image_url      TEXT,
    entry_fee           NUMERIC(10,2) NOT NULL DEFAULT 0,
    home_facility_id    INTEGER,
    created_by_user_id  INTEGER NOT NULL REFERENCES app_user(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE league_member (
    league_id   INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES app_user(id),
    role        TEXT NOT NULL CHECK (role IN ('organizer', 'player', 'collector')),
    joined_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (league_id, user_id)
);

CREATE TABLE season (
    id          SERIAL PRIMARY KEY,
    league_id   INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    start_date  DATE NOT NULL,
    end_date    DATE NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX season_league_id_idx ON season(league_id);

CREATE TABLE event (
    id                      SERIAL PRIMARY KEY,
    season_id               INTEGER NOT NULL REFERENCES season(id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    format                  TEXT NOT NULL CHECK (format IN (
                                'stroke_play',
                                'best_ball',
                                'high_ball',
                                'vegas',
                                'up_and_back',
                                'vegas_up_and_back',
                                'oceans_6',
                                'scramble',
                                'alternate_shot',
                                'low_high_total'
                            )),
    course_configuration_id INTEGER,
    facility_id             INTEGER,
    entry_fee               NUMERIC(10,2) NOT NULL DEFAULT 0,
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    players_pick_teams      BOOLEAN NOT NULL DEFAULT FALSE,
    team_size               INTEGER NOT NULL DEFAULT 1 CHECK (team_size BETWEEN 1 AND 4),
    signup_token            TEXT NOT NULL UNIQUE,
    ctp_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    ctp_entry_fee           NUMERIC(10,2) NOT NULL DEFAULT 0,
    long_drive_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    long_drive_entry_fee    NUMERIC(10,2) NOT NULL DEFAULT 0,
    handicap_allowance      NUMERIC(5,1) NOT NULL DEFAULT 100,
    scoring_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    -- Null means no cap. A number waitlists signups past it, in the order they were added.
    field_size              INTEGER CHECK (field_size IS NULL OR field_size >= 1),
    deleted_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX event_season_id_idx ON event(season_id);

CREATE TABLE round (
    id                      SERIAL PRIMARY KEY,
    event_id                INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    round_number            INTEGER NOT NULL,
    play_date               DATE NOT NULL,
    course_configuration_id INTEGER,
    UNIQUE (event_id, round_number)
);

-- Lower ladder_order is farther back. Up & Back moves that way when the team is net under par.
CREATE TABLE round_tee_set (
    id                  SERIAL PRIMARY KEY,
    round_id            INTEGER NOT NULL REFERENCES round(id) ON DELETE CASCADE,
    platform_tee_set_id INTEGER NOT NULL,
    name                TEXT NOT NULL,
    hex_color_code      TEXT,
    ladder_order        INTEGER NOT NULL,
    UNIQUE (round_id, ladder_order),
    UNIQUE (round_id, platform_tee_set_id)
);

CREATE TABLE round_hole (
    id                      SERIAL PRIMARY KEY,
    round_id                INTEGER NOT NULL REFERENCES round(id) ON DELETE CASCADE,
    sequence                INTEGER NOT NULL,
    platform_hole_id        INTEGER NOT NULL,
    display_hole_number     INTEGER,
    par                     INTEGER NOT NULL,
    stroke_index            INTEGER,
    default_tee_set_id      INTEGER REFERENCES round_tee_set(id),
    UNIQUE (round_id, sequence)
);

CREATE TABLE event_registration (
    id                  SERIAL PRIMARY KEY,
    event_id            INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    user_id             INTEGER NOT NULL REFERENCES app_user(id),
    paid                BOOLEAN NOT NULL DEFAULT FALSE,
    paid_at             TIMESTAMPTZ,
    ctp_entered         BOOLEAN NOT NULL DEFAULT FALSE,
    long_drive_entered  BOOLEAN NOT NULL DEFAULT FALSE,
    ctp_paid            BOOLEAN NOT NULL DEFAULT FALSE,
    long_drive_paid     BOOLEAN NOT NULL DEFAULT FALSE,
    handicap_index      NUMERIC(4,1) NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (event_id, user_id)
);

CREATE TABLE team (
    id                  SERIAL PRIMARY KEY,
    event_id            INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    created_by_user_id  INTEGER REFERENCES app_user(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX team_event_id_idx ON team(event_id);

CREATE TABLE team_member (
    team_id INTEGER NOT NULL REFERENCES team(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES app_user(id),
    PRIMARY KEY (team_id, user_id)
);

CREATE TABLE score (
    id                  SERIAL PRIMARY KEY,
    round_id            INTEGER NOT NULL REFERENCES round(id) ON DELETE CASCADE,
    sequence            INTEGER NOT NULL,
    user_id             INTEGER REFERENCES app_user(id),
    team_id             INTEGER REFERENCES team(id) ON DELETE CASCADE,
    gross               INTEGER,
    kept                BOOLEAN,
    updated_by_user_id  INTEGER REFERENCES app_user(id),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT score_owner CHECK (
        (user_id IS NOT NULL AND team_id IS NULL)
        OR (user_id IS NULL AND team_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX score_user_hole_idx
    ON score (round_id, sequence, user_id)
    WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX score_team_hole_idx
    ON score (round_id, sequence, team_id)
    WHERE team_id IS NOT NULL;

CREATE TABLE side_game_result (
    id              SERIAL PRIMARY KEY,
    event_id        INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    competition     TEXT NOT NULL CHECK (competition IN ('closest_to_pin', 'long_drive')),
    winner_user_id  INTEGER REFERENCES app_user(id),
    UNIQUE (event_id, competition)
);

CREATE TABLE payout (
    id          SERIAL PRIMARY KEY,
    event_id    INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES app_user(id),
    team_id     INTEGER REFERENCES team(id) ON DELETE SET NULL,
    place       INTEGER,
    amount      NUMERIC(10,2) NOT NULL DEFAULT 0,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX payout_event_id_idx ON payout(event_id);

-- One row is one group. A foursome is at most 4 players: one 4-player team,
-- two 2-player teams, or up to four individuals. Threesomes leave a spot empty.
-- Several groups may share a tee time when they start on different holes.
-- The application enforces the 4-player cap.
CREATE TABLE tee_group (
    id             SERIAL PRIMARY KEY,
    event_id       INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    tee_time       TIME NOT NULL,
    starting_hole  INTEGER NOT NULL DEFAULT 1,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX tee_group_event_id_idx ON tee_group(event_id);

CREATE UNIQUE INDEX tee_group_event_time_hole_idx
    ON tee_group (event_id, tee_time, starting_hole);

CREATE TABLE tee_group_member (
    id            SERIAL PRIMARY KEY,
    tee_group_id  INTEGER NOT NULL REFERENCES tee_group(id) ON DELETE CASCADE,
    user_id       INTEGER REFERENCES app_user(id) ON DELETE CASCADE,
    team_id       INTEGER REFERENCES team(id) ON DELETE CASCADE,
    CONSTRAINT tee_group_member_owner CHECK (
        (user_id IS NOT NULL AND team_id IS NULL)
        OR (user_id IS NULL AND team_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX tee_group_member_user_idx
    ON tee_group_member (tee_group_id, user_id)
    WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX tee_group_member_team_idx
    ON tee_group_member (tee_group_id, team_id)
    WHERE team_id IS NOT NULL;

-- A pick up game is one round outside league play. It has a host, not a season.
-- Guests live on the game only. They are not app users and cannot sign in.
-- Scores use the same formats as league play. The application passes pickup
-- player ids into the scorer where league play passes user ids.
CREATE TABLE pickup_game (
    id                      SERIAL PRIMARY KEY,
    host_user_id            INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    play_date               DATE NOT NULL,
    format                  TEXT NOT NULL CHECK (format IN (
                                'stroke_play', 'best_ball', 'best_ball_match', 'oceans_6', 'oceans_11', 'scramble', 'gauntlet'
                            )),
    team_size               INTEGER NOT NULL DEFAULT 1 CHECK (team_size BETWEEN 1 AND 4),
    handicap_allowance      NUMERIC(5,1) NOT NULL DEFAULT 100,
    facility_id             INTEGER,
    course_configuration_id INTEGER,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX pickup_game_host_idx ON pickup_game(host_user_id);
CREATE INDEX pickup_game_play_date_idx ON pickup_game(play_date);

CREATE TABLE pickup_round (
    id             SERIAL PRIMARY KEY,
    game_id        INTEGER NOT NULL UNIQUE REFERENCES pickup_game(id) ON DELETE CASCADE,
    starting_hole  INTEGER
);

CREATE TABLE pickup_round_tee_set (
    id                  SERIAL PRIMARY KEY,
    round_id            INTEGER NOT NULL REFERENCES pickup_round(id) ON DELETE CASCADE,
    platform_tee_set_id INTEGER NOT NULL,
    name                TEXT NOT NULL,
    hex_color_code      TEXT,
    ladder_order        INTEGER NOT NULL,
    UNIQUE (round_id, ladder_order),
    UNIQUE (round_id, platform_tee_set_id)
);

CREATE TABLE pickup_round_hole (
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

CREATE TABLE pickup_player (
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

CREATE INDEX pickup_player_game_idx ON pickup_player(game_id);

CREATE UNIQUE INDEX pickup_player_user_idx
    ON pickup_player (game_id, user_id)
    WHERE user_id IS NOT NULL;

ALTER TABLE pickup_game
    ADD COLUMN gauntlet_runner_player_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN gauntlet_challenger_1_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN gauntlet_challenger_2_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL,
    ADD COLUMN gauntlet_challenger_3_id INTEGER REFERENCES pickup_player(id) ON DELETE SET NULL;

CREATE TABLE pickup_team (
    id          SERIAL PRIMARY KEY,
    game_id     INTEGER NOT NULL REFERENCES pickup_game(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX pickup_team_game_idx ON pickup_team(game_id);

-- A player is on at most one team. player_id is unique across every game
-- because each pickup_player row already belongs to one game.
CREATE TABLE pickup_team_member (
    team_id   INTEGER NOT NULL REFERENCES pickup_team(id) ON DELETE CASCADE,
    player_id INTEGER NOT NULL UNIQUE REFERENCES pickup_player(id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, player_id)
);

-- Several groups may play the same day. The application caps a group at 4 players.
CREATE TABLE pickup_group (
    id             SERIAL PRIMARY KEY,
    game_id        INTEGER NOT NULL REFERENCES pickup_game(id) ON DELETE CASCADE,
    tee_time       TIME,
    starting_hole  INTEGER NOT NULL DEFAULT 1 CHECK (starting_hole >= 1),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX pickup_group_game_idx ON pickup_group(game_id);

CREATE TABLE pickup_group_member (
    id          SERIAL PRIMARY KEY,
    group_id    INTEGER NOT NULL REFERENCES pickup_group(id) ON DELETE CASCADE,
    player_id   INTEGER REFERENCES pickup_player(id) ON DELETE CASCADE,
    team_id     INTEGER REFERENCES pickup_team(id) ON DELETE CASCADE,
    CONSTRAINT pickup_group_member_owner CHECK (
        (player_id IS NOT NULL AND team_id IS NULL)
        OR (player_id IS NULL AND team_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX pickup_group_member_player_idx
    ON pickup_group_member (player_id)
    WHERE player_id IS NOT NULL;

CREATE UNIQUE INDEX pickup_group_member_team_idx
    ON pickup_group_member (team_id)
    WHERE team_id IS NOT NULL;

CREATE TABLE pickup_score (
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

CREATE UNIQUE INDEX pickup_score_player_hole_idx
    ON pickup_score (round_id, sequence, player_id)
    WHERE player_id IS NOT NULL;

CREATE UNIQUE INDEX pickup_score_team_hole_idx
    ON pickup_score (round_id, sequence, team_id)
    WHERE team_id IS NOT NULL;

-- People the user adds often. Guests are not favorites, because a guest is not an account.
CREATE TABLE pickup_favorite (
    user_id           INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    favorite_user_id  INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, favorite_user_id),
    CHECK (user_id <> favorite_user_id)
);

-- Tables above are created by whoever runs this file. Grant that data to the
-- application role for the database you are connected to.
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
