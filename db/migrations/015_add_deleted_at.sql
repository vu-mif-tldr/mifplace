-- An account whose owner deleted their Clerk account (webhook user.deleted, or the check at
-- start: backend/src/auth/clerk-deleted.ts). The row keeps everything, the address and the
-- Clerk user id too: deleted_at only marks when the server learned of it. NULL: not deleted.
-- Signing up again in Clerk with the same address clears it, and the person is back in the
-- same account, with its pixels and its block.
ALTER TABLE users ADD COLUMN deleted_at INTEGER;
