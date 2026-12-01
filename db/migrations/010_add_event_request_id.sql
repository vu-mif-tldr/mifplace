-- A client that lost the answer to POST /api/pixels sends the same request again (MP-71). The
-- request carries an id the client made up for that one placement; the event keeps it, so the
-- repeat is answered with the event of the first request instead of a second pixel or a
-- cooldown error. NULL: placed without an id (older clients, the seed scripts, user 0).
-- The id is kept with the event for good (the log is append-only, ADR-0001), so a repeat is
-- recognised even after a restart of the server; 64 characters at most (see PlacePixelRequest).
ALTER TABLE events ADD COLUMN request_id TEXT
    CHECK (request_id IS NULL OR length(request_id) BETWEEN 1 AND 64);

-- One event per id and user: the database refuses a second one, whatever the code does.
-- Different users may happen to use the same id. Events without an id are not in the index.
CREATE UNIQUE INDEX events_user_request_id ON events(user_id, request_id)
    WHERE request_id IS NOT NULL;
