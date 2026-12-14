import { MAX_PIXEL_COOLDOWN_MS, type CooldownState, type UserRole } from '@mifplace/shared';
import { wholeNumber } from './env-number.js';

// The cooldown between two pixels of one person (FR-8): its length and the state of a user.
// The check that rejects a pixel is not here but in the database (MifDb.appendEvent), in the
// transaction of the insert, so parallel requests cannot slip past it. Administrators have no
// cooldown (FR-14) and can change its length while the server runs (FR-16, /api/admin/cooldown).

// Open question 2 of the requirements (Confluence); until it is answered, a minute
export const DEFAULT_PIXEL_COOLDOWN_SECONDS = 60;

// What the cooldown needs from the database (MifDb implements it)
export interface CooldownStore {
  // The length an administrator has set, null if none has
  getPixelCooldownMs(): number | null;
  setPixelCooldownMs(adminId: number, cooldownMs: number | null, now: number): void;
  getLastPlacementAt(userId: number): number | undefined;
}

// PIXEL_COOLDOWN_SECONDS in milliseconds: whole seconds, 0 turns the cooldown off, at most a
// day like the value of an administrator. Anything else stops the server at start.
export function pixelCooldownFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const seconds = wholeNumber(
    env,
    'PIXEL_COOLDOWN_SECONDS',
    DEFAULT_PIXEL_COOLDOWN_SECONDS,
    MAX_PIXEL_COOLDOWN_MS / 1000
  );
  return seconds * 1000;
}

// The fields of every answer about placing. A cooldown that is over is reported as none left,
// so clients need not compare clocks.
export function cooldownState(
  cooldownMs: number,
  nextPlacementAt: number | undefined,
  now: number
): CooldownState {
  if (nextPlacementAt === undefined || nextPlacementAt <= now) {
    return { cooldownMs, nextPlacementAt: null, retryAfterMs: 0 };
  }
  return { cooldownMs, nextPlacementAt, retryAfterMs: nextPlacementAt - now };
}

export class PixelCooldown {
  // defaultMs is PIXEL_COOLDOWN_SECONDS: in force until an administrator sets a length
  constructor(
    private readonly store: CooldownStore,
    readonly defaultMs: number
  ) {}

  // The length for everybody but the administrators. Read from the database every time: one
  // row, and a change by an administrator applies to the very next pixel.
  lengthMs(): number {
    return this.store.getPixelCooldownMs() ?? this.defaultMs;
  }

  setByAdmin(): boolean {
    return this.store.getPixelCooldownMs() !== null;
  }

  // null goes back to defaultMs
  set(adminId: number, cooldownMs: number | null, now: number): void {
    this.store.setPixelCooldownMs(adminId, cooldownMs, now);
  }

  // How long this user waits after a pixel. The role comes from the session, which reads it
  // from the database on every request.
  forUser(user: { role: UserRole }): number {
    return user.role === 'admin' ? 0 : this.lengthMs();
  }

  // Where the user stands now, measured from their last pixel in the log with the length in
  // force now (the same rule as the check of appendEvent).
  stateOf(user: { id: number; role: UserRole }, now: number): CooldownState {
    const cooldownMs = this.forUser(user);
    const last = cooldownMs > 0 ? this.store.getLastPlacementAt(user.id) : undefined;
    return cooldownState(cooldownMs, last === undefined ? undefined : last + cooldownMs, now);
  }
}
