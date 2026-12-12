import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { EmailBudget, HourlyQuota } from '../email-budget.js';
import { isAllowedOrigin } from '../origin.js';
import { emailDomainsFromEnv } from './config.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

describe('HourlyQuota', () => {
  it('is shared by the budgets that are given it', () => {
    const quota = new HourlyQuota(2);
    const waitlist = new EmailBudget(10 * MINUTE, 3, quota);
    const accounts = new EmailBudget(MINUTE, 5, quota);
    waitlist.record('a@vu.lt', 0);
    accounts.record('b@vu.lt', 0);
    assert.equal(waitlist.check('c@vu.lt', MINUTE), 'global');
    assert.equal(accounts.check('c@vu.lt', MINUTE), 'global');
    // An email that was not sent gives its place back to both
    accounts.release('b@vu.lt', 0);
    assert.equal(waitlist.check('c@vu.lt', MINUTE), 'ok');
    assert.equal(accounts.check('c@vu.lt', HOUR), 'ok');
  });
});

describe('isAllowedOrigin', () => {
  it('allows no Origin, the own host and the listed origins', () => {
    assert.equal(isAllowedOrigin(undefined, 'vu.place', []), true);
    assert.equal(isAllowedOrigin('https://vu.place', 'vu.place', []), true);
    assert.equal(isAllowedOrigin('https://VU.place', 'vu.place', []), true);
    assert.equal(isAllowedOrigin('http://localhost:5173', 'localhost:3000', []), false);
    assert.equal(
      isAllowedOrigin('http://localhost:5173', 'localhost:3000', ['http://localhost:5173/']),
      true
    );
  });

  it('refuses other sites and broken values', () => {
    assert.equal(isAllowedOrigin('https://evil.example', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('https://vu.place.evil.example', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('https://vu.place', undefined, []), false);
    assert.equal(isAllowedOrigin('null', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('ftp://vu.place', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('https://user@vu.place', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('https://vu.place/path', 'vu.place', []), false);
    assert.equal(isAllowedOrigin('https://evil.example', 'vu.place', ['not a url']), false);
  });
});

describe('emailDomainsFromEnv', () => {
  it('defaults to vu.lt, supports * for any domain, and reads a comma-separated list', () => {
    assert.deepEqual(emailDomainsFromEnv({}), ['vu.lt']);
    assert.deepEqual(emailDomainsFromEnv({ ALLOWED_EMAIL_DOMAINS: ' ' }), ['vu.lt']);
    assert.deepEqual(emailDomainsFromEnv({ ALLOWED_EMAIL_DOMAINS: '*' }), []);
    assert.deepEqual(emailDomainsFromEnv({ ALLOWED_EMAIL_DOMAINS: 'VU.lt, example.org' }), [
      'vu.lt',
      'example.org',
    ]);
  });

  it('stops at start on something that is not a domain', () => {
    for (const value of ['vu', '@vu.lt', 'vu.lt,', '*.vu.lt', 'vu.lt example.org']) {
      assert.throws(
        () => emailDomainsFromEnv({ ALLOWED_EMAIL_DOMAINS: value }),
        /Invalid ALLOWED_EMAIL_DOMAINS/,
        value
      );
    }
  });
});
