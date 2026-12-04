-- How many players play this event. Signups past that wait, in the order they were added.
-- Null means no cap, which is every event created before the waitlist.
-- Run this connected to the application database as the table owner, before deploying the API.

ALTER TABLE event
    ADD COLUMN IF NOT EXISTS field_size INTEGER;

ALTER TABLE event
    DROP CONSTRAINT IF EXISTS event_field_size_check;

ALTER TABLE event
    ADD CONSTRAINT event_field_size_check CHECK (field_size IS NULL OR field_size >= 1);
