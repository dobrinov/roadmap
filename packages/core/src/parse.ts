import {
  type Day, type YearWindow, addMonths, dayFromYMD, endOfMonth, formatDay, formatLong, formatMonthYear, formatShort,
  isMonthToken, monthIndex, parseDuration, parseIso, resolveYear, todayDay, windowAround, yearWindow, ymd,
} from './dates';
import { DEFAULT_PROCESS } from './process';
import {
  type Brand, type DateChange, type Diagnostic, type Doc, type Freeze, type Initiative, type Item, type LaneMode, type MaybeWindow, type Phase,
  type PhaseStyle, type Question, type Rule, type Snooze, type Vision, type WhenForm, LANE_MODES,
} from './types';
import { leadLine, worklogLine } from './worklog';

export interface Token {
  text: string;
  start: number;
  end: number;
  quoted: boolean;
}

/** Splits a line into tokens, honouring "quoted strings" and // comments. */
export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === ' ' || ch === '\t') { i++; continue; }
    if (ch === '/' && line[i + 1] === '/') break;
    if (ch === '"') {
      const close = line.indexOf('"', i + 1);
      const end = close === -1 ? line.length : close + 1;
      out.push({ text: line.slice(i + 1, close === -1 ? line.length : close), start: i, end, quoted: true });
      i = end;
      continue;
    }
    let j = i;
    while (j < line.length && line[j] !== ' ' && line[j] !== '\t' && line[j] !== '"' && !(line[j] === '/' && line[j + 1] === '/')) j++;
    out.push({ text: line.slice(i, j), start: i, end: j, quoted: false });
    i = j;
  }
  return out;
}

/**
 * Lines that say who may see an initiative, written under its heading: `public "what it means for customers"` and
 * `internal`. A plan may have phases called `public` or `internal`: their lines have a date, not quoted text, after the word.
 */
export function audienceLine(line: string): 'public' | 'internal' | null {
  const toks = tokenize(line);
  const head = toks[0];
  if (!head || head.quoted) return null;
  if (head.text === 'public' && toks[1]?.quoted) return 'public';
  if (head.text === 'internal' && toks.length === 1) return 'internal';
  return null;
}

export const KEYWORDS = new Set(['after', 'also', 'by', 'done', 'maybe', 'fixed', 'lane', 'draft', 'accepted', 'snoozed']);
const ID_RE = /^[a-z0-9][a-z0-9-]*$/i;
const REF_RE = /^[a-z0-9][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)?$/i;
const STYLES: PhaseStyle[] = ['solid', 'dashed', 'hatched', 'milestone'];

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

/** A date as written: the year is left out when the line doesn't give one. */
interface DateHit {
  month0: number;
  /** Left out for a whole month ("Nov"). */
  date?: number;
  /** Left out when the date is written without a year. */
  year?: number;
  soft: boolean;
  tentative: boolean;
  next: number;
}

function parseDateAt(tokens: Token[], i: number): DateHit | null {
  const tok = tokens[i];
  if (!tok || tok.quoted) return null;
  let text = tok.text;
  const soft = text.startsWith('~');
  if (soft) text = text.slice(1);
  let tentative = false;
  const iso = parseIso(text.replace(/\?$/, ''));
  if (iso !== null) {
    const { year, month0, date } = ymd(iso);
    return { month0, date, year, soft, tentative: text.endsWith('?'), next: i + 1 };
  }
  const bareMonth = text.replace(/\?$/, '');
  if (!isMonthToken(bareMonth)) return null;
  if (text.endsWith('?')) tentative = true;
  const month0 = monthIndex(bareMonth);
  let next = i + 1;
  let date: number | undefined;
  const dayTok = tokens[next];
  if (dayTok && !dayTok.quoted && /^\d{1,2}\??$/.test(dayTok.text)) {
    date = parseInt(dayTok.text, 10);
    if (dayTok.text.endsWith('?')) tentative = true;
    next++;
  }
  let year: number | undefined;
  const yearTok = tokens[next];
  if (yearTok && !yearTok.quoted && /^\d{4}\??$/.test(yearTok.text)) {
    year = parseInt(yearTok.text, 10);
    if (yearTok.text.endsWith('?')) tentative = true;
    next++;
  }
  return { month0, date, year, soft, tentative, next };
}

/** The first and last day a date covers in a given year (a whole month covers the month). */
function daysOf(h: DateHit, year: number): { first: Day; last: Day } {
  const first = dayFromYMD(year, h.month0, h.date ?? 1);
  return { first, last: h.date === undefined ? endOfMonth(first) : first };
}

/**
 * The years of a "from .. to" pair. A yearless end follows its start (the first time it comes round on or after
 * it, so "Nov 9 .. Feb 2" crosses the new year); a yearless start before a written end year comes just before
 * that end ("Nov .. Dec 2027" is Nov 2027). Only a start with neither falls back to the window.
 * The same month written backwards ("Nov 9 .. Nov 2") stays in one year: that is a typo, not a year-long bar.
 */
export function rangeYears(a: { month0: number; date?: number; year?: number }, b: { month0: number; year?: number }, win: YearWindow): [number, number] {
  if (a.year !== undefined && b.year !== undefined) return [a.year, b.year];
  if (b.year !== undefined) return [a.month0 > b.month0 ? b.year - 1 : b.year, b.year];
  const ya = a.year ?? resolveYear(a.month0, a.date, win);
  return [ya, b.month0 < a.month0 ? ya + 1 : ya];
}

export interface WhenHit {
  start: Day;
  end: Day;
  softEnd: boolean;
  /** The latest it can end, when the end is a range (`~Feb 13` or `~+8w` after it). */
  latest?: Day;
  tentative: boolean;
  form: WhenForm;
  next: number;
  span: [number, number];
  /** Something worth a warning that still gave a usable date (an end before its start is read as one day). */
  warning?: string;
}

/**
 * Reads one date typed into a field ("Dec 11", "Dec 11 2027", "2027-12-11", "Dec"), placing a yearless date
 * exactly where the parser would place it in this plan. For an end, pass its start as `from`: a yearless end
 * then lands on or after the start, as it would after ".." in the file, and a whole month means its last day.
 * Returns null for anything else, rather than guessing from part of it.
 */
export function readDate(win: YearWindow, text: string, from?: Day): Day | null {
  const toks = tokenize(text.trim());
  const h = parseDateAt(toks, 0);
  if (!h) return null;
  if (h.next !== toks.length) {
    // A whole "Mar 1 .. Apr 2" or "Mar 1 +2w" typed into a start field: its start.
    const t = toks[h.next]!.text;
    if (t !== '..' && !/^\+\d+[dwm]$/.test(t)) return null;
    const w = parseWhen(toks, 0, win);
    return typeof w === 'string' ? null : w.start;
  }
  if (from === undefined) return daysOf(h, h.year ?? resolveYear(h.month0, h.date, win)).first;
  const f = ymd(from);
  const [, year] = rangeYears({ month0: f.month0, date: f.date, year: f.year }, h, win);
  return daysOf(h, year).last;
}

/**
 * Reads a date, range or duration at token `i`. `win` places dates written without a year
 * (see `resolveYear`); a range's end is placed relative to its start.
 */
export function parseWhen(tokens: Token[], i: number, win: YearWindow): WhenHit | string {
  const w = parseWhenOnly(tokens, i, win);
  if (typeof w === 'string' || w.start === w.end && w.form === 'single') return w;
  return withLatest(tokens, w, win);
}

/**
 * The latest end after a range or duration: `~Feb 13` (a date) or `~+8w` (a length from the start), so
 * `Dec 19 +6w ~+8w` takes 6 to 8 weeks. Before the likely end it's a mistake, and is left out with a warning.
 */
function withLatest(tokens: Token[], w: WhenHit, win: YearWindow): WhenHit {
  const tok = tokens[w.next];
  if (!tok || tok.quoted || !tok.text.startsWith('~')) return w;
  let latest: Day | undefined;
  let next = w.next + 1;
  const dur = /^~\+(\d+[dwm])$/.exec(tok.text);
  if (dur) latest = w.start + Math.max(1, parseDuration(dur[1]!)!) - 1;
  else {
    const h = parseDateAt(tokens, w.next);
    if (!h || !h.soft) return w;
    const e = ymd(w.end);
    const [, year] = rangeYears({ month0: e.month0, date: e.date, year: e.year }, h, win);
    latest = daysOf(h, year).last;
    next = h.next;
  }
  const span: [number, number] = [w.span[0], tokens[next - 1]!.end];
  if (latest <= w.end) {
    return { ...w, next, span, warning: w.warning ?? `The latest end (${formatLong(latest)}) isn't after the likely end (${formatLong(w.end)}), so it is left out` };
  }
  return { ...w, latest, next, span };
}

function parseWhenOnly(tokens: Token[], i: number, win: YearWindow): WhenHit | string {
  const a = parseDateAt(tokens, i);
  if (!a) return 'Expected a date like "Nov 9", "2026-11-09" or "Nov 9 .. Dec 7"';
  const spanStart = tokens[i]!.start;
  const sep = tokens[a.next];
  if (sep && !sep.quoted && sep.text === '..') {
    const b = parseDateAt(tokens, a.next + 1);
    if (!b) return 'Expected an end date after ".."';
    const [ya, yb] = rangeYears(a, b, win);
    const start = daysOf(a, ya).first;
    let end = daysOf(b, yb).last;
    let warning: string | undefined;
    if (end < start) {
      warning = `The end (${formatLong(end)}) is before the start (${formatLong(start)}), so it is read as one day`;
      end = start;
    }
    return {
      start, end, softEnd: b.soft, tentative: a.tentative || b.tentative, form: 'range',
      next: b.next, span: [spanStart, tokens[b.next - 1]!.end], warning,
    };
  }
  const { first, last } = daysOf(a, a.year ?? resolveYear(a.month0, a.date, win));
  // Usually takes a range of time, and could be sooner: `+6w..8w` (or `+6..8w`).
  const usual = sep && !sep.quoted ? /^\+(\d+)([dwm])?\.\.(\d+)([dwm])$/.exec(sep.text) : null;
  if (usual) {
    const lo = parseDuration(`${usual[1]}${usual[2] ?? usual[4]}`)!, hi = parseDuration(`${usual[3]}${usual[4]}`)!;
    const end = first + Math.max(1, lo) - 1, latest = first + Math.max(1, hi) - 1;
    return {
      start: first, end, ...(latest > end ? { latest } : {}), softEnd: false, tentative: a.tentative, form: 'duration',
      next: a.next + 1, span: [spanStart, sep!.end],
      ...(latest > end ? {} : { warning: `The longest (${usual[3]}${usual[4]}) isn't longer than the shortest, so it is read as ${usual[1]}${usual[2] ?? usual[4]}` }),
    };
  }
  if (sep && !sep.quoted && /^\+\d+[dwm]$/.test(sep.text)) {
    const len = parseDuration(sep.text.slice(1))!;
    return {
      start: first, end: first + Math.max(1, len) - 1, softEnd: false, tentative: a.tentative, form: 'duration',
      next: a.next + 1, span: [spanStart, sep.end],
    };
  }
  return {
    start: first, end: last, softEnd: false, tentative: a.tentative,
    form: a.date === undefined ? 'range' : 'single', next: a.next, span: [spanStart, tokens[a.next - 1]!.end],
  };
}

/** The dates of a `moved` line, keeping `~` and `?` only when they're there. */
function loggedSpan(w: WhenHit): DateChange['from'] {
  return { start: w.start, end: w.end, ...(w.softEnd ? { softEnd: true } : {}), ...(w.tentative ? { tentative: true } : {}) };
}

export interface ParseOptions {
  /** Overrides "today" (otherwise the file's `today` line, then the system clock). */
  today?: Day;
  /**
   * Warn about dates that look wrong (outside the range, done in the future). On by default; the company view
   * turns it off because each team's plan already reports its own.
   */
  dateWarnings?: boolean;
}

export function parse(text: string, opts: ParseOptions = {}): Doc {
  const lines = text.split(/\r?\n/);
  const diagnostics: Diagnostic[] = [];
  const diag = (line: number, message: string, severity: Diagnostic['severity'] = 'error') =>
    diagnostics.push({ line, severity, message });

  const brand: Brand = {};
  const rules: Rule[] = [];
  const phases: Phase[] = [];
  let title: string | undefined;
  let range: Doc['range'];
  let today: Day | undefined;
  let yearStart = 0;
  let lanes: LaneMode = 'auto';
  let processName: string | undefined;
  let usesProcess: string | undefined;
  const systemToday = opts.today ?? todayDay();

  // Pass 1 — directives (so items can use phases/range declared anywhere).
  const tokenized = lines.map((l) => tokenize(l));
  tokenized.forEach((toks, ln) => {
    const head = toks[0];
    if (!head || head.quoted) return;
    const arg = (k: number) => toks[k]?.text;
    switch (head.text) {
      case 'plan':
      case 'gantt': // older files
        title = arg(1);
        break;
      case 'range': {
        // Older versions of the app wrote `range "Dec 2026 .. Mar 2028"`: read the quoted text as the dates.
        const rt = toks[1]?.quoted ? tokenize(toks[1].text) : toks.slice(1);
        const w = parseWhen(rt, 0, windowAround(systemToday));
        if (typeof w === 'string') diag(ln, `range: ${w}`);
        else {
          if (w.warning) diag(ln, `range: ${w.warning}`, 'warning');
          range = { start: w.start, end: w.end };
        }
        break;
      }
      case 'today': {
        const w = parseWhen(toks, 1, windowAround(systemToday));
        if (typeof w === 'string') diag(ln, `today: ${w}`);
        else today = w.start;
        break;
      }
      case 'lanes': {
        const m = arg(1) as LaneMode;
        if (!LANE_MODES.includes(m)) diag(ln, 'lanes needs auto, one or split, e.g. lanes one', 'warning');
        else lanes = m;
        break;
      }
      case 'year': {
        // year starts Apr
        const m = arg(1) === 'starts' && arg(2) ? monthIndex(arg(2)!) : -1;
        if (m < 0) diag(ln, 'year needs a month, e.g. year starts Apr');
        else yearStart = m;
        break;
      }
      case 'brand': {
        const key = arg(1);
        const val = arg(2);
        if (!val) { diag(ln, 'brand needs a value, e.g. brand accent #4F46E5'); break; }
        if (key === 'name') brand.name = val;
        else if (key === 'logo') brand.logo = val;
        else if (key === 'accent') brand.accent = val;
        else if (key === 'font') brand.font = val;
        else if (key === 'theme' && (val === 'light' || val === 'dark')) brand.theme = val;
        else diag(ln, `Unknown brand setting "${key}"`, 'warning');
        break;
      }
      case 'rule': {
        if (arg(1) === 'buffer' && arg(3) === 'before' && arg(4)) {
          const days = parseDuration(arg(2) ?? '');
          if (days === null) diag(ln, 'rule buffer needs a duration like 2w');
          // `for <team>`: the company view keeps each team's rules to that team's work.
          else rules.push({ kind: 'buffer', days, phase: arg(4)!, line: ln, ...(arg(5) === 'for' && arg(6) ? { team: arg(6) } : {}) });
        } else diag(ln, 'Unknown rule. Try: rule buffer 2w before ga', 'warning');
        break;
      }
      case 'process':
        processName = arg(1);
        break;
      case 'use':
        if (arg(1) === 'process') usesProcess = arg(2);
        break;
      case 'phase': {
        const id = arg(1);
        if (!id || !ID_RE.test(id)) { diag(ln, 'phase needs an id, e.g. phase spike "Spike" violet dashed'); break; }
        let k = 2;
        let name = id;
        if (toks[k]?.quoted) { name = toks[k]!.text; k++; }
        let color = 'slate';
        let style: PhaseStyle = 'solid';
        let required = false;
        let anywhere = false;
        for (; k < toks.length; k++) {
          const t = toks[k]!.text;
          if ((STYLES as string[]).includes(t)) style = t as PhaseStyle;
          else if (t === 'required') required = true;
          else if (t === 'optional') required = false;
          else if (t === 'anywhere') anywhere = true;
          else color = t;
        }
        if (phases.some((p) => p.id === id)) diag(ln, `Phase "${id}" is defined twice`);
        phases.push({ id, name, color, style, required, anywhere, line: ln });
        break;
      }
      default:
    }
  });
  if (phases.length === 0) DEFAULT_PROCESS.phases.forEach((p) => phases.push({ ...p, line: -1 }));
  const phaseById = new Map(phases.map((p) => [p.id, p] as const));
  // Every date written without a year is placed in this one window, so single dates, range ends and maybe
  // windows all agree (see `resolveYear`).
  const effectiveToday = opts.today ?? today ?? systemToday;
  const win = yearWindow(range, effectiveToday);

  // Pass 2 — headings and items.
  const visions: Vision[] = [];
  const initiatives: Initiative[] = [];
  const items: Item[] = [];
  const usedIds = new Set<string>();
  const usedHeadingIds = new Set<string>();
  const uniqueIn = (set: Set<string>, base: string) => {
    let id = base;
    for (let n = 2; set.has(id); n++) id = `${base}-${n}`;
    set.add(id);
    return id;
  };
  const headingId = (base: string) => uniqueIn(usedHeadingIds, base);
  const unique = (base: string) => uniqueIn(usedIds, base);
  let vision: Vision | undefined;
  let initiative: Initiative | undefined;
  const ensureVision = (ln: number) => {
    if (!vision) {
      vision = { id: headingId('plan'), title: 'Plan', line: ln, initiatives: [] };
      visions.push(vision);
    }
    return vision;
  };
  const ensureInitiative = (ln: number) => {
    const v = ensureVision(ln);
    if (!initiative || initiative.visionId !== v.id) {
      initiative = { id: headingId(`${v.id}-general`), title: v.title, line: ln, visionId: v.id, items: [] };
      v.initiatives.push(initiative);
      initiatives.push(initiative);
    }
    return initiative;
  };

  const sections: Doc['sections'] = [];
  const freezes: Freeze[] = [];
  /** What a `freeze` line is for: the goal or section heading above it, or (none yet) the whole plan. */
  let freezeScope: { vision: Vision } | { section: Doc['sections'][number] } | null = null;
  /** The goal or initiative whose heading came just before (only description lines since): where a `> …` line goes. */
  let describing: { description?: string } | undefined;
  lines.forEach((raw, ln) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('//')) return;
    if (trimmed.startsWith('>')) {
      const t = trimmed.slice(1).trim();
      if (!describing) diag(ln, 'A description (> …) goes on the line right under the heading of a goal (#) or an initiative (##)', 'warning');
      else if (t) describing.description = describing.description ? `${describing.description} ${t}` : t;
      return;
    }
    // Who may see it is written with the description, so `> …` lines may come before or after it.
    const audience = audienceLine(raw);
    const lead = leadLine(raw);
    if (!audience && lead === null) describing = undefined;
    const heading = /^(#{1,2})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1]!.length;
      let titleText = heading[2]!.replace(/\s+\/\/.*$/, '').trim();
      if (level === 1) {
        const archived = /\s+archived$/.exec(titleText);
        if (archived) titleText = titleText.slice(0, archived.index).trim();
        vision = { id: headingId(slugify(titleText)), title: titleText, line: ln, initiatives: [], ...(archived ? { archived: true } : {}) };
        visions.push(vision);
        sections[sections.length - 1]?.visionIds.push(vision.id);
        initiative = undefined;
        freezeScope = { vision };
        describing = vision;
      } else {
        const v = ensureVision(ln);
        const flags = headingFlags(titleText, phaseById);
        titleText = flags.base;
        const { blocked, lanes: iniLanes, laneCount, skips } = flags;
        let snoozed: Snooze | undefined;
        if (flags.snoozed) {
          const until = readDate(win, flags.snoozed.when);
          if (until === null || !flags.snoozed.reason) diag(ln, `snoozed needs a day and a reason, e.g. ${SNOOZE_EXAMPLE}`);
          else snoozed = { until, reason: flags.snoozed.reason };
        }
        let maybe: MaybeWindow | undefined;
        const mm = /^(.*?)\s+maybe(?:\s+(.*))?$/.exec(titleText);
        if (mm) {
          titleText = mm[1]!.trim();
          const winText = (mm[2] ?? '').trim();
          maybe = { text: winText };
          if (winText) {
            const w = parseWhen(tokenize(winText), 0, win);
            if (typeof w === 'string') diag(ln, `maybe: ${w}`, 'warning');
            else {
              if (w.warning) diag(ln, `maybe: ${w.warning}`, 'warning');
              maybe.start = w.start; maybe.end = w.end;
            }
          }
        }
        // A committed timeframe at the end of the heading: "## NZ launch  Jan .. Mar 2027" (a range, so a title
        // that merely ends in a month is left alone).
        let window: Initiative['window'];
        if (!maybe) {
          const toks = tokenize(titleText);
          const dots = toks.map((t) => t.text).lastIndexOf('..');
          for (let s = Math.max(1, dots - 3); dots > 0 && s < dots; s++) {
            const w = parseWhen(toks, s, win);
            if (typeof w === 'string' || w.next !== toks.length) continue;
            if (w.warning) diag(ln, w.warning, 'warning');
            window ={ start: w.start, end: w.end, text: titleText.slice(toks[s]!.start).trim() };
            titleText = titleText.slice(0, toks[s]!.start).trim();
            break;
          }
        }
        initiative = { id: headingId(slugify(titleText)), title: titleText, line: ln, visionId: v.id, items: [], maybe, blocked, lanes: iniLanes, ...(laneCount ? { laneCount } : {}), window, skips, ...(snoozed ? { snoozed } : {}) };
        v.initiatives.push(initiative);
        initiatives.push(initiative);
        describing = initiative;
      }
      return;
    }
    const toks = tokenized[ln]!;
    const head = toks[0]!;
    // The team and the work log (see worklog.ts) are read on their own.
    if (worklogLine(raw)) return;
    if (lead !== null) {
      // Right under a goal's heading (before any initiative) it leads the goal; under an initiative, the initiative.
      if (vision && describing === vision && vision.line >= 0) { if (lead) vision.lead = lead; }
      else if (!initiative || initiative.line < 0) diag(ln, 'lead "…" goes under a goal (#) or an initiative (##): the id of the person who leads it, e.g. lead "maya"', 'warning');
      else if (lead) initiative.lead = lead;
      return;
    }
    if (audience) {
      if (!initiative || initiative.line < 0) {
        diag(ln, audience === 'public'
          ? 'public "…" goes under an initiative (##): what it means for customers, e.g. public "Get paid out in minutes"'
          : 'internal goes under an initiative (##): it keeps the initiative out of what customers see', 'warning');
      } else if (audience === 'internal') initiative.internal = true;
      else {
        const t = toks[1]!.text.replace(/\s+/g, ' ').trim();
        if (t) initiative.public = initiative.public ? `${initiative.public} ${t}` : t;
        if (toks.length > 2) diag(ln, `public: didn't understand "${toks.slice(2).map((x) => x.text).join(' ')}". Put the whole text in one pair of quotes`, 'warning');
      }
      return;
    }
    if (head.text === 'section' && !head.quoted) {
      if (toks[1]?.text) { sections.push({ title: toks[1].text, visionIds: [], line: ln }); freezeScope = { section: sections[sections.length - 1]! }; }
      else diag(ln, 'section needs a name, e.g. section "Payments"');
      return;
    }
    // A plan may have a phase called `freeze`: its lines have a date, not a quoted name, after the word.
    if (head.text === 'freeze' && !head.quoted && (toks[1]?.quoted || !phaseById.has('freeze'))) {
      const example = 'e.g. freeze "Holiday freeze" Dec 18 .. Jan 4';
      if (!toks[1]?.quoted || !toks[1].text.trim()) { diag(ln, `freeze needs a name in quotes and its dates, ${example}`); return; }
      const w = parseWhen(toks, 2, win);
      if (typeof w === 'string') { diag(ln, `freeze: ${w}, ${example}`); return; }
      if (w.warning) diag(ln, `freeze: ${w.warning}`, 'warning');
      const f: Freeze = { name: toks[1].text.trim(), start: w.start, end: w.end, line: ln };
      let k = w.next;
      if (toks[k]?.text === 'stops' && !toks[k]!.quoted) {
        const ids: string[] = [];
        for (k++; k < toks.length && !toks[k]!.quoted; k++) {
          const id = toks[k]!.text;
          if (id === 'all') ids.push(...phases.map((p) => p.id));
          else if (id === 'none') { f.stops = []; }
          else if (phaseById.has(id)) ids.push(id);
          else diag(ln, `freeze: "${id}" is not a phase. Known phases: ${phases.map((p) => p.id).join(', ')}`, 'warning');
        }
        if (ids.length) f.stops = [...new Set(ids)];
        else if (!f.stops) diag(ln, 'freeze: stops needs one or more phases (or none), e.g. stops launch beta', 'warning');
      }
      if (k < toks.length) diag(ln, `freeze: didn't understand "${toks.slice(k).map((t) => t.text).join(' ')}"`, 'warning');
      if (freezeScope && 'vision' in freezeScope) f.visionIds = [freezeScope.vision.id];
      // A section's goals come after its line: filled in once they're all read.
      else if (freezeScope) f.visionIds = freezeScope.section.visionIds;
      freezes.push(f);
      return;
    }
    if (['plan', 'gantt', 'range', 'today', 'year', 'lanes', 'brand', 'rule', 'process', 'use', 'phase', 'moved', 'question'].includes(head.text)) return;
    const phase = phaseById.get(head.text);
    if (!phase) {
      diag(ln, `"${head.text}" is not a phase. Known phases: ${phases.map((p) => p.id).join(', ')}`);
      return;
    }
    // `when ready` in place of the date: the day is worked out from what it waits on, below.
    const ready = toks[1]?.text === 'when' && !toks[1].quoted && toks[2]?.text === 'ready' && !toks[2].quoted;
    if (ready && phase.style !== 'milestone') {
      diag(ln, `when ready is for milestones (a launch, a decision). ${phase.name} needs dates`);
      return;
    }
    const w = ready
      ? { start: 0, end: 0, softEnd: false, tentative: false, form: 'single' as const, span: [toks[1]!.start, toks[2]!.end] as [number, number], next: 3 }
      : parseWhen(toks, 1, win);
    if (typeof w === 'string') { diag(ln, w); return; }
    if ('warning' in w && w.warning) diag(ln, w.warning, 'warning');
    const ini = ensureInitiative(ln);
    let id: string | undefined;
    let label: string | undefined;
    let by: string | undefined;
    let lane: number | undefined;
    const after: string[] = [];
    const also: string[] = [];
    let done = false;
    let fixed = false;
    let accepted: string | undefined;
    let snoozed: Snooze | undefined;
    for (let k = w.next; k < toks.length; k++) {
      const t = toks[k]!;
      if (t.text === 'snoozed' && !t.quoted) {
        // `snoozed until Jan 12 "why"`: a day they come back and a reason are both required.
        const bad = () => diag(ln, `snoozed needs a day and a reason, e.g. ${SNOOZE_EXAMPLE}`);
        const until = toks[k + 1]?.text === 'until' && !toks[k + 1]!.quoted ? parseWhen(toks, k + 2, win) : null;
        // One complaint for a broken snooze, not one for each word of it.
        if (!until || typeof until === 'string' || until.form !== 'single') { bad(); break; }
        const why = toks[until.next];
        if (!why?.quoted || !why.text.trim()) { bad(); break; }
        snoozed = { until: until.start, reason: why.text.trim() };
        k = until.next;
      } else if (t.text === 'accepted' && !t.quoted) {
        // The reason is required: an accepted warning with no why is just a hidden one.
        const why = toks[k + 1];
        if (!why?.quoted || !why.text.trim()) diag(ln, 'accepted needs a reason in quotes, e.g. accepted "Legal agreed to one week of buffer"');
        else { accepted = why.text.trim(); k++; }
      } else if (t.quoted) {
        if (label === undefined) label = t.text;
        else diag(ln, 'Only one "label" per line');
      } else if (t.text === 'by') {
        const who = toks[k + 1];
        if (!who) diag(ln, 'by needs a name, e.g. by Apple');
        else { by = who.text; k++; }
      } else if (t.text === 'lane') {
        const n = Number(toks[k + 1]?.text);
        if (!Number.isInteger(n) || n < 1) diag(ln, 'lane needs a number, e.g. lane 2');
        else { lane = n; k++; }
      } else if (t.text === 'after') {
        while (toks[k + 1] && !toks[k + 1]!.quoted && REF_RE.test(toks[k + 1]!.text) && !KEYWORDS.has(toks[k + 1]!.text)) {
          after.push(toks[k + 1]!.text);
          k++;
        }
        if (after.length === 0) diag(ln, 'after needs one or more ids');
      } else if (t.text === 'also' && !t.quoted) {
        // `also apac`: it counts toward other goals too (a launch in Australia under Cards is APAC's as well).
        while (toks[k + 1] && !toks[k + 1]!.quoted && REF_RE.test(toks[k + 1]!.text) && !KEYWORDS.has(toks[k + 1]!.text)) {
          also.push(toks[k + 1]!.text);
          k++;
        }
        if (also.length === 0) diag(ln, 'also needs one or more goal ids, e.g. also apac');
      } else if (t.text === 'done') {
        done = true;
      } else if (t.text === 'fixed') {
        fixed = true;
      } else if (t.text === 'draft') {
        // Left over from an older version, which had drafts to approve: ignored.
      } else if (id === undefined && ID_RE.test(t.text) && !KEYWORDS.has(t.text)) {
        id = t.text;
      } else {
        diag(ln, `Didn't understand "${t.text}"`);
      }
    }
    // A milestone is one day. Keeping the start of a range without a word hides that the rest of it was dropped.
    if (ready && fixed) {
      diag(ln, 'An agreed (fixed) date can’t also be “when ready”: fixed is ignored', 'warning');
      fixed = false;
    }
    if (phase.style === 'milestone' && w.end !== w.start) {
      diag(ln, `${phase.name} is a milestone, so it takes one date. Only ${formatShort(w.start)} is used; for a window, use a bar phase`, 'warning');
    }
    let explicitId = true;
    if (id === undefined) {
      explicitId = false;
      id = unique(`${ini.id}~${phase.id}`);
    } else if (usedIds.has(id)) {
      diag(ln, `The id "${id}" is used twice`);
      id = unique(id);
    } else usedIds.add(id);
    const item: Item = {
      id, explicitId, phase: phase.id, start: w.start, end: phase.style === 'milestone' ? w.start : w.end,
      softEnd: w.softEnd, ...(w.latest !== undefined && phase.style !== 'milestone' ? { latest: w.latest } : {}), tentative: w.tentative, form: w.form, label, by, lane, after, ...(also.length ? { also } : {}), done, fixed, accepted, ...(snoozed ? { snoozed } : {}), questions: [], line: ln,
      whenSpan: w.span, initiativeId: ini.id, visionId: ini.visionId, ...(ready ? { ready: true } : {}),
    };
    ini.items.push(item);
    items.push(item);
  });

  const itemById = new Map(items.map((it) => [it.id, it] as const));
  // Finished work can't be held up: a `blocked` flag left on an initiative whose phases are all done is ignored.
  for (const ini of initiatives) if (ini.blocked && ini.items.length && ini.items.every((it) => it.done)) delete ini.blocked;
  for (const it of items) {
    for (const ref of it.after) {
      if (ref.includes(':')) continue; // cross-plan reference, resolved by a workspace
      if (!itemById.has(ref)) diag(it.line, `after: no item has the id "${ref}"`);
    }
  }
  resolveReady(items, itemById, rules, freezes, phases, effectiveToday, diag);

  // Questions about a phase or launch: `question <id> "…"`, and `answer "…"` once it's answered.
  tokenized.forEach((toks, ln) => {
    if (toks[0]?.text !== 'question' || toks[0].quoted) return;
    const bad = (why: string) => diag(ln, `question: ${why}. Expected: question <id> "What is not clear?"  answer "The answer, once there is one"`, 'warning');
    const id = toks[1]?.quoted ? undefined : toks[1]?.text;
    if (!id) return bad('needs the id of the phase or launch it is about');
    const it = itemById.get(id);
    if (!it) return bad(`no item has the id "${id}"`);
    if (!toks[2]?.quoted || !toks[2].text.trim()) return bad('needs the question in quotes');
    const q: Question = { text: toks[2].text.trim(), line: ln };
    if (toks.length > 3) {
      if (toks[3]!.text !== 'answer' || toks[3]!.quoted || !toks[4]?.quoted || toks.length > 5) return bad(`didn't understand "${toks.slice(3).map((t) => t.text).join(' ')}"`);
      if (toks[4].text.trim()) q.answer = toks[4].text.trim();
    }
    it.questions.push(q);
  });
  rules.forEach((r) => { if (!phaseById.has(r.phase)) diag(r.line, `rule: unknown phase "${r.phase}"`, 'warning'); });
  if (opts.dateWarnings !== false) {
    for (const d of dateWarnings(items, initiatives, range, effectiveToday)) diag(d.line, d.message, 'warning');
  }

  // Recorded date changes: `moved <id>  <dates>  to  <dates>  on <day>`.
  const dateChanges: DateChange[] = [];
  tokenized.forEach((toks, ln) => {
    if (toks[0]?.text !== 'moved' || toks[0].quoted) return;
    const bad = (why: string) => diag(ln, `moved: ${why}. Expected: moved <id>  Nov 30 2026 .. Dec 18 2026  to  Dec 7 2026 .. Jan 4 2027  on Nov 28 2026`, 'warning');
    const id = toks[1]?.text;
    if (!id) return bad('needs the id of the phase');
    const a = parseWhen(toks, 2, win);
    if (typeof a === 'string') return bad(a);
    if (toks[a.next]?.text !== 'to') return bad('needs "to" between the old and new dates');
    const b = parseWhen(toks, a.next + 1, win);
    if (typeof b === 'string') return bad(b);
    if (toks[b.next]?.text !== 'on') return bad('needs "on" and the day it was recorded');
    const on = parseWhen(toks, b.next + 1, win);
    if (typeof on === 'string') return bad(on);
    const c: DateChange = { id, from: loggedSpan(a), to: loggedSpan(b), on: on.start, line: ln };
    for (let i = on.next; i < toks.length; i++) {
      const t = toks[i]!;
      const quoted = toks[i + 1]?.quoted ? toks[i + 1]!.text : undefined;
      if (t.quoted) return bad(`didn't understand "${t.text}"`);
      if (t.text === 'rescope') c.rescope = true;
      else if ((t.text === 'because' || t.text === 'as') && quoted !== undefined) {
        if (t.text === 'because') c.reason = quoted; else c.name = quoted;
        i++;
      // `shared` is left over from an older version, which tracked what had been communicated: ignored.
      } else if (t.text !== 'shared') return bad(`didn't understand "${t.text}"`);
    }
    // Teams wrote reasons as a comment at the end of the line before `because` existed: read those too.
    const comment = lines[ln]!.slice(toks[toks.length - 1]!.end).trim();
    if (!c.reason && comment.startsWith('//') && comment.slice(2).trim()) c.reason = comment.slice(2).trim();
    dateChanges.push({ ...c, legacy: true });
  });
  // Date changes in the work log: `note moved  on <day>  by <who>  about <initiative> as "…"  phase <id> named "…"
  //   from <dates>  to <dates>  [rescope]  ["why"]`.
  tokenized.forEach((toks, ln) => {
    if (toks[0]?.text !== 'note' || toks[0].quoted || toks[1]?.text !== 'moved' || toks[1].quoted) return;
    const bad = (why: string) => diag(ln, `note moved: ${why}. Expected: note moved  on Dec 8 2026  phase <id>  from Nov 30 2026 .. Dec 18 2026  to Dec 7 2026 .. Jan 4 2027  "why"`, 'warning');
    const c: Partial<DateChange> = { line: ln };
    for (let i = 2; i < toks.length; i++) {
      const t = toks[i]!;
      const next = toks[i + 1];
      const quoted = next?.quoted ? next.text : undefined;
      if (t.quoted) { if (c.reason === undefined && t.text.trim()) c.reason = t.text.trim(); continue; }
      if (t.text === 'on' || t.text === 'from' || t.text === 'to') {
        const w = parseWhen(toks, i + 1, win);
        if (typeof w === 'string') return bad(`"${t.text}": ${w}`);
        if (t.text === 'on') c.on = w.start; else if (t.text === 'from') c.from = loggedSpan(w); else c.to = loggedSpan(w);
        i = w.next - 1;
      } else if ((t.text === 'by' || t.text === 'about' || t.text === 'phase') && next && !next.quoted) {
        if (t.text === 'phase') c.id = next.text; else if (t.text === 'by') c.by = next.text; else c.about = next.text;
        i++;
      } else if (t.text === 'named' && quoted !== undefined) { if (quoted.trim()) c.name = quoted.trim(); i++; }
      else if ((t.text === 'as' || t.text === 'context') && quoted !== undefined) i++;
      else if (t.text === 'source' && quoted !== undefined) i += toks[i + 2]?.quoted ? 2 : 1;
      else if (t.text === 'rescope') c.rescope = true;
      else return bad(`didn't understand "${t.text}"`);
    }
    if (!c.id) return bad('needs the phase: phase <id>');
    if (!c.from || !c.to) return bad('needs the dates: from <dates> to <dates>');
    if (c.on === undefined) return bad('needs the day it was logged: on <day>');
    dateChanges.push(c as DateChange);
  });
  dateChanges.sort((a, b) => a.line - b.line);
  // `also` names goals: a typo would quietly count it nowhere.
  for (const it of items) for (const g of it.also ?? []) {
    if (!visions.some((v) => v.id === g)) diag(it.line, `also ${g}: no goal has that id (${visions.map((v) => v.id).join(', ')})`, 'warning');
  }

  return {
    text, lines, title, range, today: opts.today ?? today, yearStart, lanes, brand, rules, processName, usesProcess,
    phases, phaseById, visions, initiatives, items, itemById, dateChanges, sections, diagnostics,
    freezes: freezes.map((f) => (f.visionIds ? { ...f, visionIds: [...f.visionIds] } : f)),
    refDay: win.start, yearWindow: win,
  };
}

/**
 * Dates for `when ready` milestones: the day the work they wait on ends (a milestone they wait on counts on its day),
 * plus any buffer rule for their phase, moved past freezes that stop them, and not before today while open. One
 * waiting on another is worked out first; a loop keeps today.
 */
function resolveReady(
  items: Item[], itemById: Map<string, Item>, rules: Rule[], freezes: Freeze[], phases: Phase[],
  today: Day, diag: (line: number, message: string, severity?: 'error' | 'warning') => void,
): void {
  const state = new Map<string, 'busy' | 'done'>();
  const visit = (it: Item): void => {
    if (!it.ready || state.get(it.id) === 'done') return;
    if (state.get(it.id) === 'busy') { diag(it.line, 'when ready: this waits on itself through its after links'); return; }
    state.set(it.id, 'busy');
    let day = -Infinity;
    for (const ref of it.after) {
      const s = itemById.get(ref);
      if (!s) continue;
      visit(s);
      day = Math.max(day, s.end);
    }
    if (day === -Infinity) {
      diag(it.line, 'when ready needs to know what it waits on: add after <id>, e.g. after beta');
      day = today;
    } else {
      for (const r of rules) {
        if (r.kind === 'buffer' && r.phase === it.phase && (!r.team || it.id.startsWith(`${r.team}--`))) day += r.days;
      }
    }
    if (!it.done) day = Math.max(day, today);
    // A freeze that stops it pushes it to the day after; freezes back to back push it on again.
    const milestones = phases.filter((p) => p.style === 'milestone').map((p) => p.id);
    for (let moved = true; moved;) {
      moved = false;
      for (const f of freezes) {
        if (f.visionIds && !f.visionIds.includes(it.visionId)) continue;
        if (!(f.stops ?? milestones).includes(it.phase)) continue;
        if (day >= f.start && day <= f.end) { day = f.end + 1; moved = true; }
      }
    }
    it.start = day;
    it.end = day;
    state.set(it.id, 'done');
  };
  items.forEach(visit);
}

/** "Nov 26 2027" or "Sep 1 2026 – Nov 30 2026": always with years, since these warnings are about the year. */
function spanText(start: Day, end: Day): string {
  return start === end ? formatLong(start) : `${formatLong(start)} – ${formatLong(end)}`;
}

/**
 * Dates that are probably in the wrong year, which would otherwise go unnoticed: work outside the plan's
 * range (cut off, or not drawn at all), and work marked done that hasn't started yet.
 */
function dateWarnings(items: Item[], initiatives: Initiative[], range: Doc['range'], today: Day): Diagnostic[] {
  const out: Diagnostic[] = [];
  const warn = (line: number, message: string) => out.push({ line, severity: 'warning', message });
  const shown = range && `${formatMonthYear(range.start)} – ${formatMonthYear(range.end)}`;
  for (const it of items) {
    if (it.done && it.start > today) {
      warn(it.line, `Marked done, but it starts ${formatDay(it.start, today)}, after today (${formatDay(today, today)}). Is the year right?`);
    }
    if (!range || (it.start >= range.start && it.end <= range.end)) continue;
    const when = spanText(it.start, it.end);
    if (it.end < range.start || it.start > range.end) {
      warn(it.line, `${when} is outside the plan's dates (${shown}), so it doesn't show on the chart. Is the year right? Write it, e.g. "Nov 26 2027", or change the dates in Customise › Timeline.`);
    } else {
      warn(it.line, `${when} runs past the plan's dates (${shown}), so part of it is cut off.`);
    }
  }
  // A heading's timeframe or maybe window is a rough plan, so only one that can't show at all is worth a warning.
  for (const ini of initiatives) {
    const w = ini.window ?? (ini.maybe?.start !== undefined ? { start: ini.maybe.start, end: ini.maybe.end! } : undefined);
    if (!range || !w || (w.end >= range.start && w.start <= range.end)) continue;
    warn(ini.line, `${spanText(w.start, w.end)} is outside the plan's dates (${shown}), so it doesn't show on the chart. Is the year right?`);
  }
  return out;
}

export interface HeadingFlags {
  base: string;
  blocked?: { reason: string };
  lanes?: LaneMode;
  /** Lines kept even while empty: `lanes 3` (or with a layout, `lanes one 3`). */
  laneCount?: number;
  /** Required phases the initiative doesn't need: `no ga`. */
  skips?: string[];
  /** `snoozed until Jan 12 "why"`, as written (the day is read with the plan's year window). */
  snoozed?: { when: string; reason: string };
}

const SNOOZE_EXAMPLE = 'snoozed until Jan 12 "Waiting on legal"';

/**
 * Splits the flags off the end of an initiative heading's text, in any order:
 * `Title  maybe Jan .. Mar  lanes one  no ga  blocked "why"  snoozed until Jan 12 "why"` → base "Title  maybe Jan .. Mar".
 *
 * `blocked` needs its quoted reason (`blocked ""` for none), so a title that merely ends in the word, such as
 * "Payments blocked", stays a title. `no <phase>` is only read when every word after `no` is one of the plan's
 * phases (pass them as `phases`), so "Say no more" stays a title too.
 */
export function headingFlags(text: string, phases?: { has(id: string): boolean }): HeadingFlags {
  let base = text.trim();
  let blocked: { reason: string } | undefined;
  let lanes: LaneMode | undefined;
  let laneCount: number | undefined;
  let seenLanes = false;
  let skips: string[] | undefined;
  let snoozed: HeadingFlags['snoozed'];
  for (;;) {
    const z = /^(.*?)\s+snoozed\s+until\s+([^"]+?)\s+"([^"]*)"$/.exec(base);
    if (z && !snoozed) { base = z[1]!.trim(); snoozed = { when: z[2]!.trim(), reason: z[3]!.trim() }; continue; }
    const b = /^(.*?)\s+blocked\s+"([^"]*)"$/.exec(base);
    if (b && !blocked) { base = b[1]!.trim(); blocked = { reason: b[2]!.trim() }; continue; }
    const l = /^(.*?)\s+lanes(?:\s+(auto|one|split))?(?:\s+([1-9]\d?))?$/.exec(base);
    if (l && !seenLanes && (l[2] || l[3])) {
      base = l[1]!.trim(); seenLanes = true;
      if (l[2]) lanes = l[2] as LaneMode;
      if (l[3] && Number(l[3]) > 1) laneCount = Number(l[3]);
      continue;
    }
    const n = /^(.*\S)\s+no((?:\s+[a-z0-9][a-z0-9-]*)+)$/i.exec(base);
    const ids = n ? n[2]!.trim().split(/\s+/) : [];
    if (n && !skips && phases && ids.every((id) => phases.has(id))) { base = n[1]!.trim(); skips = ids; continue; }
    return { base, blocked, lanes, ...(laneCount ? { laneCount } : {}), skips, ...(snoozed ? { snoozed } : {}) };
  }
}

/** The effective "today" for a document. */
export function docToday(doc: Doc): Day {
  return doc.today ?? todayDay();
}

/** Visible date range: the file's range, or the data's extent padded to whole months. */
export function docRange(doc: Doc): { start: Day; end: Day } {
  if (doc.range) return doc.range;
  const days: Day[] = [];
  for (const it of doc.items) days.push(it.start, it.end);
  for (const ini of doc.initiatives) if (ini.maybe?.start !== undefined) days.push(ini.maybe.start, ini.maybe.end!);
  for (const ini of doc.initiatives) if (ini.window) days.push(ini.window.start, ini.window.end);
  const t = docToday(doc);
  if (days.length === 0) return { start: addMonths(t, -1), end: addMonths(t, 6) - 1 };
  const min = Math.min(...days, t);
  const max = Math.max(...days, t);
  return { start: addMonths(min, 0), end: addMonths(max, 1) - 1 };
}
