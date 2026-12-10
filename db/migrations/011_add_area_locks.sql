-- Locked areas and restoring an area (FR-15, FR-17; MP-153).

-- The colour of a cell at a past moment is its newest event up to that moment: with this index
-- that is one step down the index per cell, instead of a scan of the whole log. The rowid (the
-- event id) is part of every index, so this is an index on (position, id). It also serves the
-- history of a cell (getPixelHistory).
CREATE INDEX events_position ON events(position);

-- A rectangle of cells where only administrators may place (x0..x1, y0..y1, both ends
-- included). A lock is active while removed_at is NULL; unlocking fills removed_by and
-- removed_at, the row stays, as the admin log does.
CREATE TABLE canvas_locks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    x0          INTEGER NOT NULL CHECK (x0 >= 0),
    y0          INTEGER NOT NULL CHECK (y0 >= 0),
    x1          INTEGER NOT NULL,
    y1          INTEGER NOT NULL,
    created_by  INTEGER NOT NULL REFERENCES users(id),
    created_at  INTEGER NOT NULL,
    removed_by  INTEGER REFERENCES users(id),
    removed_at  INTEGER,
    CHECK (x1 >= x0 AND y1 >= y0),
    CHECK ((removed_by IS NULL) = (removed_at IS NULL))
) STRICT;

-- admin_log gets three actions that are not about an account: restore, lock and unlock. Their
-- details are JSON (the area, the moment, the events written). SQLite cannot change a CHECK, so
-- the table is rebuilt as in 009; nothing refers to admin_log, so this works with foreign keys on.
CREATE TABLE admin_log_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id        INTEGER NOT NULL REFERENCES users(id),
    action          TEXT NOT NULL
                      CHECK (action IN ('block', 'unblock', 'end_sessions', 'set_cooldown',
                                        'restore', 'lock', 'unlock')),
    target_user_id  INTEGER REFERENCES users(id),
    details         TEXT,
    timestamp       INTEGER NOT NULL,
    CHECK ((target_user_id IS NULL) = (action IN ('set_cooldown', 'restore', 'lock', 'unlock')))
) STRICT;

INSERT INTO admin_log_new (id, admin_id, action, target_user_id, details, timestamp)
    SELECT id, admin_id, action, target_user_id, details, timestamp FROM admin_log;

DROP TABLE admin_log;

ALTER TABLE admin_log_new RENAME TO admin_log;
