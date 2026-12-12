import { z } from 'zod';
import {
  CanvasAreaRequestSchema,
  CanvasAreaSchema,
  ErrorResponseSchema,
  areaCells,
} from './api.js';

// Accounts: sign-in with an email address and a password (docs/api.md, "Accounts").
// The backend checks requests with these schemas, the frontend checks the forms and the
// responses with the same ones.

export const UserRoleSchema = z.enum(['user', 'admin']);
export type UserRole = z.infer<typeof UserRoleSchema>;

// Is the address in one of the domains or in a subdomain of one? ['vu.lt'] allows vu.lt,
// mif.vu.lt, mif.stud.vu.lt, ... Which domains may register is a setting of the server (FR-2).
export function isAllowedEmail(email: string, domains: readonly string[]): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return false;
  const domain = email.slice(at + 1).toLowerCase();
  return domains.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

// name+anything@... reaches the mailbox of name@... (Microsoft 365, which VU uses, does this),
// so one person could register any number of accounts.
export function hasSubaddress(email: string): boolean {
  return email.slice(0, email.lastIndexOf('@')).includes('+');
}

// An address as typed in a form: spaces around it are dropped and it is stored in lower case,
// so Jonas@VU.lt and jonas@vu.lt are one account. Whether its domain may register is checked
// apart (isAllowedEmail), the list is known only to the server.
export const AccountEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('not a valid email address'));

export const PASSWORD_MIN_LENGTH = 10;
// Hashing time grows with the length, so there is an upper limit too
export const PASSWORD_MAX_LENGTH = 128;

// A password being set. Length is the only rule: no required digits or symbols.
export const NewPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `password must be at most ${PASSWORD_MAX_LENGTH} characters`);

// A password being checked against the stored one: the rules for new passwords may change,
// an existing one must still be accepted.
const CurrentPasswordSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);

// The token from an email link: 32 random bytes as base64url
export const EmailTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'not a valid link');

// Body of POST /api/auth/register
export const RegisterRequestSchema = z.object({
  email: AccountEmailSchema,
  password: NewPasswordSchema,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

// Body of POST /api/auth/login
export const LoginRequestSchema = z.object({
  email: AccountEmailSchema,
  password: CurrentPasswordSchema,
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

// Body of POST /api/auth/verify
export const VerifyEmailRequestSchema = z.object({ token: EmailTokenSchema });
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

// Body of POST /api/auth/password/forgot
export const ForgotPasswordRequestSchema = z.object({ email: AccountEmailSchema });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

// Body of POST /api/auth/password/reset
export const ResetPasswordRequestSchema = z.object({
  token: EmailTokenSchema,
  password: NewPasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

// Body of POST /api/auth/password/change
export const ChangePasswordRequestSchema = z.object({
  currentPassword: CurrentPasswordSchema,
  newPassword: NewPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

// Body of DELETE /api/auth/account: the password once more, so a forgotten open tab is not
// enough to delete an account
export const DeleteAccountRequestSchema = z.object({ password: CurrentPasswordSchema });
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

// Body of POST /api/admin/users/:id/block
export const BlockUserRequestSchema = z.object({
  reason: z.string().trim().min(1, 'say why the account is blocked').max(500),
});
export type BlockUserRequest = z.infer<typeof BlockUserRequestSchema>;

// Query of GET /api/admin/users: a part of the address
export const AdminUsersQuerySchema = z.object({
  query: z.string().trim().toLowerCase().min(1).max(100),
});

// An account as an administrator sees it. Times are Unix milliseconds.
export const AdminUserSchema = z.object({
  id: z.int().nonnegative(),
  email: z.string(),
  role: UserRoleSchema,
  createdAt: z.int(),
  verifiedAt: z.int().nullable(),
  bannedAt: z.int().nullable(),
  banReason: z.string().nullable(),
  // Signed-in browsers: the active sessions of the account in Clerk. Null when Clerk did not
  // answer in time or failed, and for an account that is not linked to Clerk.
  sessions: z.int().nonnegative().nullable(),
});
export type AdminUser = z.infer<typeof AdminUserSchema>;

// 200 response of GET /api/admin/users
export const AdminUsersResponseSchema = z.object({
  success: z.literal(true),
  users: z.array(AdminUserSchema),
});
export type AdminUsersResponse = z.infer<typeof AdminUsersResponseSchema>;

// 200 response of the admin routes that act on one account
export const AdminUserResponseSchema = z.object({
  success: z.literal(true),
  user: AdminUserSchema,
});
export type AdminUserResponse = z.infer<typeof AdminUserResponseSchema>;

// 200 response of POST /api/admin/users/:id/sessions/end
export const AdminEndSessionsResponseSchema = AdminUserResponseSchema.extend({
  // How many Clerk sessions were revoked (0 for an account that is not linked to Clerk)
  ended: z.int().nonnegative(),
});
export type AdminEndSessionsResponse = z.infer<typeof AdminEndSessionsResponseSchema>;

// The longest cooldown an administrator can set: a day. Longer is a typo, not a setting.
export const MAX_PIXEL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Body of POST /api/admin/cooldown: the new cooldown in milliseconds, 0 turns it off; null goes
// back to the server's setting (PIXEL_COOLDOWN_SECONDS)
export const SetCooldownRequestSchema = z.object({
  cooldownMs: z.int().min(0).max(MAX_PIXEL_COOLDOWN_MS).nullable(),
});
export type SetCooldownRequest = z.infer<typeof SetCooldownRequestSchema>;

// 200 response of GET and POST /api/admin/cooldown
export const AdminCooldownResponseSchema = z.object({
  success: z.literal(true),
  // The cooldown in force for everybody but the administrators, in milliseconds
  cooldownMs: z.int().nonnegative(),
  // The server's setting (PIXEL_COOLDOWN_SECONDS), in force while no administrator has set one
  defaultCooldownMs: z.int().nonnegative(),
  // Whether cooldownMs is an administrator's value
  setByAdmin: z.boolean(),
});
export type AdminCooldownResponse = z.infer<typeof AdminCooldownResponseSchema>;

// The largest area one restore takes, in cells (64 x 64). Every changed cell is a new event
// and goes to every open page in one live message; a larger area takes several requests.
export const MAX_RESTORE_CELLS = 4096;

// A locked area as GET/POST /api/admin/locks return it
export const CanvasLockSchema = z.object({
  id: z.int().positive(),
  area: CanvasAreaSchema,
  // The administrator who locked it, and when (Unix ms)
  createdBy: z.int().nonnegative(),
  createdAt: z.int().nonnegative(),
});
export type CanvasLock = z.infer<typeof CanvasLockSchema>;

// Body of POST /api/admin/locks: the area to lock
export const LockAreaRequestSchema = z.strictObject({ area: CanvasAreaRequestSchema });
export type LockAreaRequest = z.infer<typeof LockAreaRequestSchema>;

// 200 response of GET /api/admin/locks: the locks in force, oldest first
export const AdminLocksResponseSchema = z.object({
  success: z.literal(true),
  locks: z.array(CanvasLockSchema),
});
export type AdminLocksResponse = z.infer<typeof AdminLocksResponseSchema>;

// 201 response of POST /api/admin/locks and 200 of DELETE /api/admin/locks/:id: the lock
export const AdminLockResponseSchema = z.object({
  success: z.literal(true),
  lock: CanvasLockSchema,
});
export type AdminLockResponse = z.infer<typeof AdminLockResponseSchema>;

// Body of POST /api/admin/restore: the area and the moment it goes back to, either an event id
// (0: before the first pixel) or a time (Unix ms: the newest event placed at or before it).
// blankColorId paints the cells that had no colour at that moment and have one now; left out
// or null, they keep their colour. dryRun answers what would change and writes nothing.
// Unknown fields are refused, so a misspelt dryRun never writes.
export const RestoreAreaRequestSchema = z
  .strictObject({
    area: CanvasAreaRequestSchema.refine((area) => areaCells(area) <= MAX_RESTORE_CELLS, {
      message: `at most ${MAX_RESTORE_CELLS} cells at a time`,
    }),
    eventId: z.int().nonnegative().optional(),
    at: z.int().nonnegative().optional(),
    blankColorId: z.int().nullable().optional(),
    dryRun: z.boolean().optional(),
  })
  .refine((body) => (body.eventId === undefined) !== (body.at === undefined), {
    message: 'give exactly one of eventId and at',
  });
export type RestoreAreaRequest = z.infer<typeof RestoreAreaRequestSchema>;

// 200 response of POST /api/admin/restore
export const RestoreAreaResponseSchema = z.object({
  success: z.literal(true),
  // Whether this was a dry run: then nothing was written
  dryRun: z.boolean(),
  // The moment the area went back to: the last event that counted, and its time (Unix ms;
  // null for 0, the empty canvas)
  toEventId: z.int().nonnegative(),
  toEventAt: z.int().nonnegative().nullable(),
  // Who placed pixels in the area after that moment, most pixels first: what the restore would
  // undo. In a dry run only; null when the restore was written
  changedBy: z
    .array(
      z.object({
        userId: z.int().nonnegative(),
        pixels: z.int().positive(),
        firstEventId: z.int().positive(),
        firstAt: z.int().nonnegative(),
        lastAt: z.int().nonnegative(),
      })
    )
    .nullable(),
  // How many cells differ from that moment: written, or in a dry run would be written
  changes: z.int().nonnegative(),
  // How many cells got a new event, and the ids of those events (contiguous); both null
  // when nothing was written. To undo the restore, restore the area to firstEventId - 1.
  written: z.int().nonnegative(),
  firstEventId: z.int().positive().nullable(),
  lastEventId: z.int().positive().nullable(),
  // Cells that had no colour at that moment and have one now (painted blankColorId, or left as
  // they are without it)
  blankCells: z.int().nonnegative(),
});
export type RestoreAreaResponse = z.infer<typeof RestoreAreaResponseSchema>;

// The signed-in user, as the page sees it
export const AuthUserSchema = z.object({
  email: z.string(),
  role: UserRoleSchema,
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

// 200 response of POST /api/auth/login and GET /api/auth/me
export const AuthUserResponseSchema = z.object({
  success: z.literal(true),
  user: AuthUserSchema,
});
export type AuthUserResponse = z.infer<typeof AuthUserResponseSchema>;

// Why an /api/auth request failed, for the page to pick its own text. The error text next to
// it is English and for developers.
export const AuthErrorCodeSchema = z.enum([
  // 400: the body does not match the schema
  'invalid_request',
  // 400: the address is not in an allowed domain, or has a "+" part
  'email_not_allowed',
  // 401 on login, 403 on password change and account deletion: wrong email or password
  'invalid_credentials',
  // 401: no session, or it has expired
  'unauthenticated',
  // 403: the password is right, the address is not verified yet
  'email_not_verified',
  // 403: the account is blocked
  'banned',
  // 403: the request comes from another site
  'forbidden_origin',
  // 403: the route is for administrators
  'forbidden',
  // 404: there is no such account (or lock, /api/admin/locks)
  'not_found',
  // 404: the link from the email is unknown, used or expired
  'invalid_token',
  // 429: too many wrong passwords for this account
  'too_many_attempts',
  // 503: the email could not be sent, or the hourly mail quota is used up
  'mail_unavailable',
  // 503: too many passwords are being checked at once
  'busy',
  // 502: Clerk failed or did not answer in time (admin: revoking the sessions of an account)
  'clerk_unavailable',
  // 500
  'internal',
]);
export type AuthErrorCode = z.infer<typeof AuthErrorCodeSchema>;

// Body of an /api/auth error response. The per-IP rate limit (429) has no code.
export const AuthErrorResponseSchema = ErrorResponseSchema.extend({
  code: AuthErrorCodeSchema.optional(),
});
export type AuthErrorResponse = z.infer<typeof AuthErrorResponseSchema>;
