/** Dates are whole days since 1970-01-01 (UTC). */
export type Day = number;

const MS_PER_DAY = 86_400_000;

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function dayFromYMD(year: number, month0: number, date: number): Day {
  return Math.round(Date.UTC(year, month0, date) / MS_PER_DAY);
}

export function ymd(day: Day): { year: number; month0: number; date: number; weekday: number } {
  const d = new Date(day * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month0: d.getUTCMonth(), date: d.getUTCDate(), weekday: d.getUTCDay() };
}

export function todayDay(now: Date = new Date()): Day {
  return dayFromYMD(now.getFullYear(), now.getMonth(), now.getDate());
}

export function monthIndex(token: string): number {
  const t = token.slice(0, 3).toLowerCase();
  return MONTHS.findIndex((m) => m.toLowerCase() === t);
}

export function isMonthToken(token: string): boolean {
  return /^[A-Za-z]{3,9}$/.test(token) && monthIndex(token) >= 0 &&
    MONTHS_LONG[monthIndex(token)]!.toLowerCase().startsWith(token.toLowerCase());
}

/** "Nov 18" */
export function formatShort(day: Day): string {
  const { month0, date } = ymd(day);
  return `${MONTHS[month0]} ${date}`;
}

/** "Nov 18, 2026" */
export function formatLong(day: Day): string {
  const { year, month0, date } = ymd(day);
  return `${MONTHS[month0]} ${date}, ${year}`;
}

export function formatIso(day: Day): string {
  const { year, month0, date } = ymd(day);
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
}

export function parseIso(token: string): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token);
  if (!m) return null;
  return dayFromYMD(+m[1]!, +m[2]! - 1, +m[3]!);
}

/** Parses a duration like 4w, 10d, 2m. Months count as 30 days. */
export function parseDuration(token: string): number | null {
  const m = /^(\d+)([dwm])$/.exec(token);
  if (!m) return null;
  const n = +m[1]!;
  return m[2] === 'd' ? n : m[2] === 'w' ? n * 7 : n * 30;
}

export function startOfMonth(day: Day): Day {
  const { year, month0 } = ymd(day);
  return dayFromYMD(year, month0, 1);
}

export function addMonths(day: Day, n: number): Day {
  const { year, month0 } = ymd(day);
  return dayFromYMD(year, month0 + n, 1);
}

export function endOfMonth(day: Day): Day {
  return addMonths(day, 1) - 1;
}

/**
 * Year inference for "Mon D" dates without a year: the date lands in the
 * twelve months starting one month before the reference month.
 */
export function inferYear(month0: number, ref: Day): number {
  const r = ymd(ref);
  const startMonth = r.month0 - 1;
  return month0 >= startMonth ? r.year : r.year + 1;
}

export function weeksBetween(a: Day, b: Day): number {
  return Math.round((b - a) / 7);
}
