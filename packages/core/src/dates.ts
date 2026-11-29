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

/** The days that yearless dates ("Nov 26", "Mar") are placed in. */
export interface YearWindow {
  start: Day;
  end: Day;
}

/**
 * With no `range`, yearless dates fall in the twelve months from three months before today to nine months after,
 * so in December "Jul 30" means next July while "Oct 5" still means the October just gone.
 */
export function windowAround(today: Day): YearWindow {
  const start = addMonths(today, -3);
  return { start, end: addMonths(start, 12) - 1 };
}

/** The window yearless dates resolve into: the plan's `range`, or the twelve months around today. */
export function yearWindow(range: { start: Day; end: Day } | undefined, today: Day): YearWindow {
  return range ? { start: range.start, end: range.end } : windowAround(today);
}

/**
 * The year of a date written without one ("Nov 26", or the whole month "Nov" when `date` is left out):
 * the first time it comes round inside the window, or, when it never does, the occurrence nearest the window.
 * The parser and everything that writes dates use this, so a date written without a year reads back the same.
 */
export function resolveYear(month0: number, date: number | undefined, win: YearWindow): number {
  const from = ymd(win.start).year - 1;
  const to = ymd(win.end).year + 1;
  let best = from;
  let bestGap = Infinity;
  for (let y = from; y <= to; y++) {
    const first = dayFromYMD(y, month0, date ?? 1);
    const last = date === undefined ? endOfMonth(first) : first;
    const gap = last < win.start ? win.start - last : first > win.end ? first - win.end : 0;
    // Strictly smaller, so a tie goes to the earlier year.
    if (gap < bestGap) { best = y; bestGap = gap; }
  }
  return best;
}

/** "Nov 26" in the year of `today`, "Nov 26 2027" in any other, so a message never hides which year it means. */
export function formatDay(day: Day, today: Day): string {
  const y = ymd(day).year;
  return y === ymd(today).year ? formatShort(day) : `${formatShort(day)} ${y}`;
}

/** "Dec 2026" */
export function formatMonthYear(day: Day): string {
  const { year, month0 } = ymd(day);
  return `${MONTHS[month0]} ${year}`;
}

export function weeksBetween(a: Day, b: Day): number {
  return Math.round((b - a) / 7);
}
