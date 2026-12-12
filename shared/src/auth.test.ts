import { describe, expect, it } from 'vitest';
import {
  AccountEmailSchema,
  AuthErrorResponseSchema,
  AuthUserResponseSchema,
  MAX_PIXEL_COOLDOWN_MS,
  SetCooldownRequestSchema,
  hasSubaddress,
  isAllowedEmail,
} from './auth.js';

describe('isAllowedEmail', () => {
  it('accepts the listed domains and their subdomains only', () => {
    const domains = ['vu.lt', 'example.org'];
    expect(isAllowedEmail('a@vu.lt', domains)).toBe(true);
    expect(isAllowedEmail('a@mif.stud.vu.lt', domains)).toBe(true);
    expect(isAllowedEmail('a@MIF.VU.LT', domains)).toBe(true);
    expect(isAllowedEmail('a@example.org', domains)).toBe(true);
    expect(isAllowedEmail('a@notvu.lt', domains)).toBe(false);
    expect(isAllowedEmail('a@vu.lt.evil.com', domains)).toBe(false);
    expect(isAllowedEmail('vu.lt', domains)).toBe(false);
    expect(isAllowedEmail('a@vu.lt', [])).toBe(false);
  });
});

describe('hasSubaddress', () => {
  it('finds a plus in the part before the @ only', () => {
    expect(hasSubaddress('jonas+1@vu.lt')).toBe(true);
    expect(hasSubaddress('jonas@vu.lt')).toBe(false);
    expect(hasSubaddress('jonas@a+b.vu.lt')).toBe(false);
  });
});

describe('AccountEmailSchema', () => {
  it('trims and lower-cases the address, whatever its domain', () => {
    expect(AccountEmailSchema.parse('  Jonas@MIF.stud.vu.lt ')).toBe('jonas@mif.stud.vu.lt');
    expect(AccountEmailSchema.parse('a@gmail.com')).toBe('a@gmail.com');
  });

  it('rejects broken and too long addresses', () => {
    expect(AccountEmailSchema.safeParse('a@b@vu.lt').success).toBe(false);
    expect(AccountEmailSchema.safeParse('@vu.lt').success).toBe(false);
    expect(AccountEmailSchema.safeParse(`${'a'.repeat(250)}@vu.lt`).success).toBe(false);
    expect(AccountEmailSchema.safeParse(42).success).toBe(false);
  });
});

describe('request schemas', () => {
  it('a cooldown is whole milliseconds from 0 to a day, or null for the default', () => {
    const ok = (cooldownMs: unknown) => SetCooldownRequestSchema.safeParse({ cooldownMs }).success;
    expect([0, 30_000, MAX_PIXEL_COOLDOWN_MS, null].map(ok)).toEqual([true, true, true, true]);
    expect([-1, 1.5, MAX_PIXEL_COOLDOWN_MS + 1, '60000', undefined].map(ok)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('response schemas', () => {
  it('a user has an email and a known role', () => {
    const ok = { success: true, user: { email: 'a@vu.lt', role: 'admin' } };
    expect(AuthUserResponseSchema.safeParse(ok).success).toBe(true);
    expect(
      AuthUserResponseSchema.safeParse({ ...ok, user: { email: 'a@vu.lt', role: 'root' } }).success
    ).toBe(false);
  });

  it('an error may carry a known code', () => {
    const error = { success: false, error: 'This account is blocked.' };
    expect(AuthErrorResponseSchema.safeParse(error).success).toBe(true);
    expect(AuthErrorResponseSchema.safeParse({ ...error, code: 'banned' }).success).toBe(true);
    expect(AuthErrorResponseSchema.safeParse({ ...error, code: 'whatever' }).success).toBe(false);
  });
});
