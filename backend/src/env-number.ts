// A positive integer setting from the environment. Unset or empty gives the fallback; anything
// else that is not a positive integer stops the server at start, like an invalid PORT: a typo
// must not silently turn a limit off.
export function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  // Digits only: "1e3", "1.5" and " 1" are mistakes, not settings
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || !Number.isSafeInteger(Number(raw))) {
    throw new Error(`Invalid ${name}: ${raw}`);
  }
  return Number(raw);
}

// A whole number setting where 0 means "none" (e.g. no cooldown), at most max. Unset or empty
// gives the fallback; anything else stops the server at start, for the same reason.
export function wholeNumber(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  max: number = Number.MAX_SAFE_INTEGER
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) > max) {
    throw new Error(`Invalid ${name}: ${raw} (a whole number from 0 to ${max})`);
  }
  return Number(raw);
}

// An on/off setting from the environment: "true" or "false". Unset or empty gives the
// fallback; anything else stops the server at start, for the same reason.
export function onOff(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (raw !== 'true' && raw !== 'false') throw new Error(`Invalid ${name}: ${raw}`);
  return raw === 'true';
}
