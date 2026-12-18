-- The hole a pick up round starts on. Course hole numbers can be past 18
-- when a setup joins two nines, so a group can start on those too.
-- Run this connected to the application database as the table owner, before deploying the API.

ALTER TABLE pickup_round
    ADD COLUMN IF NOT EXISTS starting_hole INTEGER;

DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'pickup_group'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%starting_hole%'
  LOOP
    EXECUTE format('ALTER TABLE pickup_group DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE pickup_group
    DROP CONSTRAINT IF EXISTS pickup_group_starting_hole_check;

ALTER TABLE pickup_group
    ADD CONSTRAINT pickup_group_starting_hole_check CHECK (starting_hole >= 1);
