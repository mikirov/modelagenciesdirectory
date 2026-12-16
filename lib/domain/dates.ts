/** Calendar helpers on plain YYYY-MM-DD strings, so time zones cannot shift a date of birth. */

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const today = (now = new Date()): string => now.toISOString().slice(0, 10);

/** Full years between two dates. Someone born on 29 February turns a year older on 1 March. */
export function ageOn(dateOfBirth: string, on: string): number {
  const [by, bm, bd] = dateOfBirth.split("-").map(Number) as [number, number, number];
  const [y, m, d] = on.split("-").map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** The latest date of birth that counts as an adult on the given date, matching ageOn. */
export function adultCutoff(on = today()): string {
  const cutoff = `${Number(on.slice(0, 4)) - 18}${on.slice(4)}`;
  return isIsoDate(cutoff) ? cutoff : `${Number(on.slice(0, 4)) - 18}-02-28`;
}

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
