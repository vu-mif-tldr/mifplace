-- The canvas saved now and then, so the server starts from it and replays only the events after
-- it instead of the whole log (MP-166). The log stays the source of truth (ADR-0001): this row is
-- a copy that can be thrown away at any time, the next start then replays the whole log again.
-- One row (id = 0), replaced by every save; the history of the canvas is the log itself.
--
-- pixels: the color id of every cell, index = position, 4 bytes each, little-endian (the
-- Int32Array of the canvas in memory), so width * height * 4 bytes.
-- last_event_id, last_event_at: the last event in it. The start uses the row only if the log
-- has an event with this id and this timestamp (ids can be issued twice after restoring a
-- backup, ADR-0003) and the canvas still has this size; otherwise it replays the whole log.
CREATE TABLE canvas_snapshot (
    id             INTEGER PRIMARY KEY CHECK (id = 0),
    last_event_id  INTEGER NOT NULL CHECK (last_event_id > 0),
    last_event_at  INTEGER NOT NULL,
    width          INTEGER NOT NULL CHECK (width > 0),
    height         INTEGER NOT NULL CHECK (height > 0),
    pixels         BLOB    NOT NULL CHECK (length(pixels) = width * height * 4),
    saved_at       INTEGER NOT NULL
) STRICT;
