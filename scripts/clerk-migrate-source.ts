import * as fs from 'node:fs';

function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== '\\n' && trimmed !== 'nil';
  }
  return true;
}

function toIsoDate(value: unknown): string | undefined {
  if (!isPresent(value)) return undefined;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  // 10 digits: Unix seconds; 13 digits: Unix milliseconds (SQLite users.created_at is Unix ms)
  const ms = num < 1e11 ? num * 1000 : num;
  return new Date(ms).toISOString();
}

export default {
  key: 'mifplace',
  label: 'VU Place (SQLite)',
  description: 'Users exported from the mifplace SQLite users table (007_add_accounts.sql).',
  transformer: {
    id: 'userId',
    email: 'email',
    password_hash: 'password',
    created_at: 'createdAt',
    verified_at: 'verifiedAt',
    role: 'role',
    banned_at: 'bannedAt',
    ban_reason: 'banReason',
  },
  carries: {
    passwords: {
      level: 'yes',
      note: 'Argon2id PHC digests from users.password_hash (old backend applied NFKC normalization).',
    },
    mfa: {
      level: 'no',
      note: 'Not used in mifplace.',
    },
    metadata: {
      level: 'yes',
      note: 'role -> publicMetadata.role; ban_reason -> privateMetadata.banReason.',
    },
  },
  defaults: {
    passwordHasher: 'argon2id',
  },
  caveats: [
    'Old mifplace password.ts normalized passwords with NFKC before hashing with Argon2id; users whose password contained non-NFKC Unicode sequences can sign in via email code or reset their password.',
    'System users (id = 0) and deleted/anonymized rows (email IS NULL) are skipped via skipReason.',
  ],
  preTransform(filePath: string, fileType: string) {
    if (fileType === 'application/json') {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
      const rows = Array.isArray(parsed) ? parsed : (parsed as { users?: unknown[] } | null)?.users;
      if (Array.isArray(rows)) return { filePath, data: rows };
    }
    return { filePath };
  },
  postTransform(user: Record<string, unknown>) {
    if (user.userId !== undefined && user.userId !== null) {
      user.userId = String(user.userId);
    }

    // Drop migration 012 column if present in the export so Clerk does not warn about it.
    delete user.clerk_user_id;

    // System user (id = 0) and deleted/anonymized accounts have no email.
    if (!isPresent(user.email)) {
      user.skipReason = user.userId === '0' ? 'system user' : 'deleted account (no email)';
      delete user.email;
      delete user.password;
      delete user.passwordHasher;
      delete user.createdAt;
      delete user.verifiedAt;
      delete user.role;
      delete user.bannedAt;
      delete user.banReason;
      return;
    }

    user.email = String(user.email).trim().toLowerCase();

    const verified = isPresent(user.verifiedAt);
    delete user.verifiedAt;
    if (!verified) {
      user.unverifiedEmailAddresses = user.email;
      delete user.email;
    }

    const iso = toIsoDate(user.createdAt);
    if (iso) user.createdAt = iso;
    else delete user.createdAt;

    if (!isPresent(user.password)) {
      delete user.password;
      delete user.passwordHasher;
    }

    if (isPresent(user.role)) {
      user.publicMetadata = {
        ...((user.publicMetadata as Record<string, unknown> | undefined) ?? {}),
        role: String(user.role),
      };
    }
    delete user.role;

    if (isPresent(user.bannedAt)) {
      user.banned = true;
    }
    delete user.bannedAt;

    if (isPresent(user.banReason)) {
      user.privateMetadata = {
        ...((user.privateMetadata as Record<string, unknown> | undefined) ?? {}),
        banReason: String(user.banReason),
      };
    }
    delete user.banReason;
  },
};
