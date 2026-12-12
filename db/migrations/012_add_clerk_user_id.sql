-- migrate:no-foreign-keys
-- Link local user rows (referenced by events, admin_log, canvas_locks) to Clerk accounts.
-- An account has an email plus either a Clerk user id, a legacy password hash, or both;
-- a system user (id = 0) has none of them.
CREATE TABLE users_new (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    clerk_user_id  TEXT UNIQUE,
    email          TEXT UNIQUE CHECK (email = lower(email) AND email LIKE '%_@_%'),
    password_hash  TEXT,
    role           TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at     INTEGER NOT NULL,
    verified_at    INTEGER,
    banned_at      INTEGER,
    ban_reason     TEXT,
    CHECK ((email IS NULL) = (password_hash IS NULL AND clerk_user_id IS NULL))
) STRICT;

INSERT INTO users_new (id, email, password_hash, role, created_at, verified_at, banned_at, ban_reason)
    SELECT id, email, password_hash, role, created_at, verified_at, banned_at, ban_reason FROM users;

DROP TABLE users;

ALTER TABLE users_new RENAME TO users;
