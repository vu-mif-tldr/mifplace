import { randomBytes } from 'node:crypto';
import { Router, type Response } from 'express';
import {
  WaitlistSignupRequestSchema,
  WaitlistTokenRequestSchema,
  zodErrorMessage,
  type ErrorResponse,
} from '@mifplace/shared';
import { EmailBudget, type HourlyQuota } from './email-budget.js';
import type { Mailer } from './mailer.js';
import { FORM_BODY_LIMIT, jsonBody } from './request-limits.js';
import { limiter, perHour, type RateLimits } from './rate-limits.js';

// The waitlist on vu.place before launch: POST /api/waitlist (see docs/api.md).
// Double opt-in: a signup only sends a link, the address counts once the link is confirmed.

// What the router needs from the database (MifDb implements it), injected so tests need no DB.
export interface WaitlistStore {
  // Adds the address or returns the existing row; an existing row keeps its token.
  addToWaitlist(
    email: string,
    token: string,
    now: number
  ): { token: string; confirmed_at: number | null };
  confirmWaitlist(token: string, notBefore: number, now: number): boolean;
  removeFromWaitlist(token: string): boolean;
}

export interface WaitlistOptions {
  store: WaitlistStore;
  mailer: Mailer;
  // Where the landing pages are, e.g. https://vu.place; the email links point there.
  publicUrl: string;
  now?: () => number;
  // Emails to one address: not more often than this, and not more than emailsPerAddressPerDay.
  // Stops anyone from flooding a stranger's mailbox through our form.
  emailIntervalMs?: number;
  emailsPerAddressPerDay?: number;
  // All emails together. The SendPulse free plan sends 50 per hour, we stay below it.
  emailsPerHour?: number;
  // The hourly quota shared with the other emails of the server (accounts); replaces emailsPerHour.
  quota?: HourlyQuota;
  // A pending address must be confirmed within this time, later the link expires.
  confirmWithinMs?: number;
}

export type WaitlistResponse = { success: true };

// Was defined here; the accounts use it too
export { EmailBudget };

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// How long a pending address may wait for confirmation; the server also deletes older ones on start.
export const CONFIRM_WITHIN_MS = 7 * DAY;

export function confirmationEmail(email: string, publicUrl: string, token: string) {
  const base = publicUrl.replace(/\/+$/, '');
  const confirmUrl = `${base}/confirm.html?t=${token}`;
  const unsubscribeUrl = `${base}/unsubscribe.html?t=${token}`;
  const text = [
    'Hi!',
    '',
    'Someone (hopefully you) asked to join the vu.place waitlist with this address.',
    'Confirm it here:',
    confirmUrl,
    '',
    'If it was not you, just ignore this email: an unconfirmed address is deleted after 7 days.',
    '',
    `Remove your address: ${unsubscribeUrl}`,
    '',
    'Team TLDR, vu.place',
  ].join('\n');
  // The token is base64url and publicUrl comes from our own config, so the URLs need no escaping.
  const html = `<p>Hi!</p>
<p>Someone (hopefully you) asked to join the vu.place waitlist with this address.</p>
<p><a href="${confirmUrl}">Confirm my address</a></p>
<p>If it was not you, just ignore this email: an unconfirmed address is deleted after 7 days.</p>
<p style="color:#666;font-size:12px"><a href="${unsubscribeUrl}">Remove my address</a> · Team TLDR, vu.place</p>`;
  return {
    to: email,
    subject: 'Confirm your place on the vu.place waitlist',
    text,
    html,
    unsubscribeUrl,
  };
}

export function createWaitlistRouter(
  {
    store,
    mailer,
    publicUrl,
    now = Date.now,
    emailIntervalMs = 10 * MINUTE,
    emailsPerAddressPerDay = 3,
    emailsPerHour = 40,
    quota,
    confirmWithinMs = CONFIRM_WITHIN_MS,
  }: WaitlistOptions,
  // Requests per IP for the three routes (rate-limits.ts); the email limits above are separate
  limits: Pick<
    RateLimits,
    'waitlistSignupsPerHour' | 'waitlistConfirmPerMinute' | 'waitlistUnsubscribePerMinute'
  >
): Router {
  const router = Router();
  const budget = new EmailBudget(emailIntervalMs, emailsPerAddressPerDay, quota ?? emailsPerHour);

  const signupLimiter = perHour(
    'RATE_LIMIT_WAITLIST_SIGNUP_PER_HOUR',
    limits.waitlistSignupsPerHour,
    'Too many signups from your network, please try later.'
  );
  // Each limiter goes before the body is parsed
  const json = jsonBody(FORM_BODY_LIMIT);

  // 202 for a new, a pending and an already confirmed address alike: the form must not tell
  // who is on the list. Only a bad address (400) and a used-up mail quota (503) differ.
  router.post(
    '/',
    signupLimiter,
    json,
    async (req, res: Response<WaitlistResponse | ErrorResponse>) => {
      const body = WaitlistSignupRequestSchema.safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({ success: false, error: zodErrorMessage(body.error) });
      }
      const { email } = body.data;
      const time = now();
      console.log(`Waitlist signup request from ${req.ip}`);

      let row;
      try {
        row = store.addToWaitlist(email, randomBytes(32).toString('base64url'), time);
      } catch (error) {
        console.error('Waitlist insert failed:', error);
        return res.status(500).json({ success: false, error: 'Internal server error' });
      }
      if (row.confirmed_at !== null) return res.status(202).json({ success: true });

      const verdict = budget.check(email, time);
      if (verdict === 'address') return res.status(202).json({ success: true });
      if (verdict === 'global') {
        return res.status(503).json({
          success: false,
          error: 'Too many signups right now, please try again in an hour.',
        });
      }
      budget.record(email, time);
      try {
        await mailer.send(confirmationEmail(email, publicUrl, row.token));
      } catch (error) {
        console.error('Waitlist email failed:', error);
        budget.release(email, time);
        return res
          .status(503)
          .json({ success: false, error: 'Could not send the email, please try again later.' });
      }
      return res.status(202).json({ success: true });
    }
  );

  router.post(
    '/confirm',
    limiter('RATE_LIMIT_WAITLIST_CONFIRM_PER_MINUTE', limits.waitlistConfirmPerMinute),
    json,
    (req, res: Response<WaitlistResponse | ErrorResponse>) => {
      const body = WaitlistTokenRequestSchema.safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({ success: false, error: zodErrorMessage(body.error) });
      }
      const time = now();
      try {
        if (store.confirmWaitlist(body.data.token, time - confirmWithinMs, time)) {
          return res.json({ success: true });
        }
      } catch (error) {
        console.error('Waitlist confirm failed:', error);
        return res.status(500).json({ success: false, error: 'Internal server error' });
      }
      return res.status(404).json({
        success: false,
        error: 'This link is unknown or has expired, please sign up again.',
      });
    }
  );

  // Always 200 for a well-formed token: removing an address that is not there is not an error.
  router.post(
    '/unsubscribe',
    limiter('RATE_LIMIT_WAITLIST_UNSUBSCRIBE_PER_MINUTE', limits.waitlistUnsubscribePerMinute),
    json,
    (req, res: Response<WaitlistResponse | ErrorResponse>) => {
      const body = WaitlistTokenRequestSchema.safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({ success: false, error: zodErrorMessage(body.error) });
      }
      try {
        store.removeFromWaitlist(body.data.token);
      } catch (error) {
        console.error('Waitlist unsubscribe failed:', error);
        return res.status(500).json({ success: false, error: 'Internal server error' });
      }
      return res.json({ success: true });
    }
  );

  return router;
}
