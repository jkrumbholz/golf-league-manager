-- Saved players a host can add to a pick up game without searching.
-- Run this connected to the application database as the table owner, before deploying the API.

CREATE TABLE IF NOT EXISTS pickup_favorite (
    user_id           INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    favorite_user_id  INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, favorite_user_id),
    CHECK (user_id <> favorite_user_id)
);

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
