-- The cooldown between two pixels of one person (FR-8, FR-16).

-- The cooldown is measured from the user's last event in the log (ADR-0001: the log is the
-- source of truth, there is no separate "last placed" column). Without this index that lookup
-- would scan the whole log on every placement. The rowid (the event id) is part of every
-- index, so "the newest event of a user" is one step down the index.
CREATE INDEX events_user_id ON events(user_id);

-- Settings an administrator changes while the server runs; one row. A NULL column means
-- "not set": the server then uses its setting from the environment (PIXEL_COOLDOWN_SECONDS).
-- pixel_cooldown_ms is in milliseconds, 0 turns the cooldown off.
CREATE TABLE settings (
    id                 INTEGER PRIMARY KEY CHECK (id = 0),
    pixel_cooldown_ms  INTEGER CHECK (pixel_cooldown_ms >= 0)
) STRICT;

INSERT INTO settings (id) VALUES (0);

-- admin_log gets an action that is not about an account: a change of the cooldown, whose
-- details are the new value in milliseconds (NULL: back to the environment's value). SQLite
-- cannot change a CHECK, so the table is rebuilt; nothing refers to admin_log, so this works
-- with foreign keys on. An account action still needs its account, a setting has none.
CREATE TABLE admin_log_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id        INTEGER NOT NULL REFERENCES users(id),
    action          TEXT NOT NULL
                      CHECK (action IN ('block', 'unblock', 'end_sessions', 'set_cooldown')),
    target_user_id  INTEGER REFERENCES users(id),
    details         TEXT,
    timestamp       INTEGER NOT NULL,
    CHECK ((target_user_id IS NULL) = (action = 'set_cooldown'))
) STRICT;

INSERT INTO admin_log_new (id, admin_id, action, target_user_id, details, timestamp)
    SELECT id, admin_id, action, target_user_id, details, timestamp FROM admin_log;

DROP TABLE admin_log;

ALTER TABLE admin_log_new RENAME TO admin_log;
