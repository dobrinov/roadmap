import {
  type Day, addMonths, dayFromYMD, endOfMonth, inferYear, isMonthToken, monthIndex,
  parseDuration, parseIso, todayDay,
} from './dates';
import { DEFAULT_PROCESS } from './process';
import {
  type Brand, type DateChange, type Diagnostic, type Doc, type Initiative, type Item, type LaneMode, type MaybeWindow, type Phase,
  type PhaseStyle, type Rule, type Vision, type WhenForm, LANE_MODES,
} from './types';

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

export const KEYWORDS = new Set(['after', 'by', 'done', 'maybe', 'fixed', 'lane', 'draft']);
const ID_RE = /^[a-z0-9][a-z0-9-]*$/i;
const REF_RE = /^[a-z0-9][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)?$/i;
const STYLES: PhaseStyle[] = ['solid', 'dashed', 'hatched', 'milestone'];

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

interface DateHit {
  day: Day;
  /** For month-only dates: last day of that month. */
  endDay: Day;
  monthOnly: boolean;
  soft: boolean;
  tentative: boolean;
  next: number;
}

function parseDateAt(tokens: Token[], i: number, ref: Day): DateHit | null {
  const tok = tokens[i];
  if (!tok || tok.quoted) return null;
  let text = tok.text;
  const soft = text.startsWith('~');
  if (soft) text = text.slice(1);
  let tentative = false;
  const iso = parseIso(text.replace(/\?$/, ''));
  if (iso !== null) {
    tentative = text.endsWith('?');
    return { day: iso, endDay: iso, monthOnly: false, soft, tentative, next: i + 1 };
  }
  const bareMonth = text.replace(/\?$/, '');
  if (!isMonthToken(bareMonth)) return null;
  if (text.endsWith('?')) tentative = true;
  const m0 = monthIndex(bareMonth);
  const dayTok = tokens[i + 1];
  if (dayTok && !dayTok.quoted && /^\d{1,2}\??$/.test(dayTok.text)) {
    const date = parseInt(dayTok.text, 10);
    if (dayTok.text.endsWith('?')) tentative = true;
    let next = i + 2;
    let year = inferYear(m0, ref);
    const yearTok = tokens[next];
    if (yearTok && !yearTok.quoted && /^\d{4}\??$/.test(yearTok.text)) {
      year = parseInt(yearTok.text, 10);
      if (yearTok.text.endsWith('?')) tentative = true;
      next++;
    }
    const day = dayFromYMD(year, m0, date);
    return { day, endDay: day, monthOnly: false, soft, tentative, next };
  }
  let next = i + 1;
  let year = inferYear(m0, ref);
  const yearTok = tokens[next];
  if (yearTok && !yearTok.quoted && /^\d{4}\??$/.test(yearTok.text)) {
    year = parseInt(yearTok.text, 10);
    if (yearTok.text.endsWith('?')) tentative = true;
    next++;
  }
  const day = dayFromYMD(year, m0, 1);
  return { day, endDay: endOfMonth(day), monthOnly: true, soft, tentative, next };
}

export interface WhenHit {
  start: Day;
  end: Day;
  softEnd: boolean;
  tentative: boolean;
  form: WhenForm;
  next: number;
  span: [number, number];
}

export function parseWhen(tokens: Token[], i: number, ref: Day): WhenHit | string {
  const a = parseDateAt(tokens, i, ref);
  if (!a) return 'Expected a date like "Nov 9", "2026-11-09" or "Nov 9 .. Dec 7"';
  const spanStart = tokens[i]!.start;
  const sep = tokens[a.next];
  if (sep && !sep.quoted && sep.text === '..') {
    const b = parseDateAt(tokens, a.next + 1, a.day);
    if (!b) return 'Expected an end date after ".."';
    const end = b.monthOnly ? b.endDay : b.day;
    if (end < a.day) return 'The end date is before the start date';
    return {
      start: a.day, end, softEnd: b.soft, tentative: a.tentative || b.tentative, form: 'range',
      next: b.next, span: [spanStart, tokens[b.next - 1]!.end],
    };
  }
  if (sep && !sep.quoted && /^\+\d+[dwm]$/.test(sep.text)) {
    const len = parseDuration(sep.text.slice(1))!;
    return {
      start: a.day, end: a.day + Math.max(1, len) - 1, softEnd: false, tentative: a.tentative, form: 'duration',
      next: a.next + 1, span: [spanStart, sep.end],
    };
  }
  return {
    start: a.day, end: a.monthOnly ? a.endDay : a.day, softEnd: false, tentative: a.tentative,
    form: a.monthOnly ? 'range' : 'single', next: a.next, span: [spanStart, tokens[a.next - 1]!.end],
  };
}

export interface ParseOptions {
  /** Overrides "today" (otherwise the file's `today` line, then the system clock). */
  today?: Day;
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
        const w = parseWhen(toks, 1, systemToday);
        if (typeof w === 'string') diag(ln, `range: ${w}`);
        else range = { start: w.start, end: w.end };
        break;
      }
      case 'today': {
        const w = parseWhen(toks, 1, systemToday);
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
          else rules.push({ kind: 'buffer', days, phase: arg(4)!, line: ln });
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
  const refDay = range ? range.start : (today ?? systemToday) - 120;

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
  lines.forEach((raw, ln) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('//')) return;
    const heading = /^(#{1,2})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1]!.length;
      let titleText = heading[2]!.replace(/\s+\/\/.*$/, '').trim();
      if (level === 1) {
        vision = { id: headingId(slugify(titleText)), title: titleText, line: ln, initiatives: [] };
        visions.push(vision);
        sections[sections.length - 1]?.visionIds.push(vision.id);
        initiative = undefined;
      } else {
        const v = ensureVision(ln);
        const flags = headingFlags(titleText);
        titleText = flags.base;
        const { blocked, lanes: iniLanes } = flags;
        let maybe: MaybeWindow | undefined;
        const mm = /^(.*?)\s+maybe(?:\s+(.*))?$/.exec(titleText);
        if (mm) {
          titleText = mm[1]!.trim();
          const winText = (mm[2] ?? '').trim();
          maybe = { text: winText };
          if (winText) {
            const w = parseWhen(tokenize(winText), 0, refDay);
            if (typeof w === 'string') diag(ln, `maybe: ${w}`, 'warning');
            else { maybe.start = w.start; maybe.end = w.end; }
          }
        }
        // A committed timeframe at the end of the heading: "## NZ launch  Jan .. Mar 2027" (a range, so a title
        // that merely ends in a month is left alone).
        let window: Initiative['window'];
        if (!maybe) {
          const toks = tokenize(titleText);
          const dots = toks.map((t) => t.text).lastIndexOf('..');
          for (let s = Math.max(1, dots - 3); dots > 0 && s < dots; s++) {
            const w = parseWhen(toks, s, refDay);
            if (typeof w === 'string' || w.next !== toks.length) continue;
            window = { start: w.start, end: w.end, text: titleText.slice(toks[s]!.start).trim() };
            titleText = titleText.slice(0, toks[s]!.start).trim();
            break;
          }
        }
        initiative = { id: headingId(slugify(titleText)), title: titleText, line: ln, visionId: v.id, items: [], maybe, blocked, lanes: iniLanes, window };
        v.initiatives.push(initiative);
        initiatives.push(initiative);
      }
      return;
    }
    const toks = tokenized[ln]!;
    const head = toks[0]!;
    if (head.text === 'section' && !head.quoted) {
      if (toks[1]?.text) sections.push({ title: toks[1].text, visionIds: [], line: ln });
      else diag(ln, 'section needs a name, e.g. section "Payments"');
      return;
    }
    if (['plan', 'gantt', 'range', 'today', 'year', 'lanes', 'brand', 'rule', 'process', 'use', 'phase', 'moved'].includes(head.text)) return;
    const phase = phaseById.get(head.text);
    if (!phase) {
      diag(ln, `"${head.text}" is not a phase. Known phases: ${phases.map((p) => p.id).join(', ')}`);
      return;
    }
    const w = parseWhen(toks, 1, refDay);
    if (typeof w === 'string') { diag(ln, w); return; }
    const ini = ensureInitiative(ln);
    let id: string | undefined;
    let label: string | undefined;
    let by: string | undefined;
    let lane: number | undefined;
    const after: string[] = [];
    let done = false;
    let fixed = false;
    for (let k = w.next; k < toks.length; k++) {
      const t = toks[k]!;
      if (t.quoted) {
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
      softEnd: w.softEnd, tentative: w.tentative, form: w.form, label, by, lane, after, done, fixed, line: ln,
      whenSpan: w.span, initiativeId: ini.id, visionId: ini.visionId,
    };
    ini.items.push(item);
    items.push(item);
  });

  const itemById = new Map(items.map((it) => [it.id, it] as const));
  for (const it of items) {
    for (const ref of it.after) {
      if (ref.includes(':')) continue; // cross-plan reference, resolved by a workspace
      if (!itemById.has(ref)) diag(it.line, `after: no item has the id "${ref}"`);
    }
  }
  rules.forEach((r) => { if (!phaseById.has(r.phase)) diag(r.line, `rule: unknown phase "${r.phase}"`, 'warning'); });

  // Recorded date changes: `moved <id>  <dates>  to  <dates>  on <day>`.
  const dateChanges: DateChange[] = [];
  tokenized.forEach((toks, ln) => {
    if (toks[0]?.text !== 'moved' || toks[0].quoted) return;
    const bad = (why: string) => diag(ln, `moved: ${why}. Expected: moved <id>  Nov 30 2026 .. Dec 18 2026  to  Dec 7 2026 .. Jan 4 2027  on Nov 28 2026`, 'warning');
    const id = toks[1]?.text;
    if (!id) return bad('needs the id of the phase');
    const a = parseWhen(toks, 2, refDay);
    if (typeof a === 'string') return bad(a);
    if (toks[a.next]?.text !== 'to') return bad('needs "to" between the old and new dates');
    const b = parseWhen(toks, a.next + 1, refDay);
    if (typeof b === 'string') return bad(b);
    if (toks[b.next]?.text !== 'on') return bad('needs "on" and the day it was recorded');
    const on = parseWhen(toks, b.next + 1, refDay);
    if (typeof on === 'string') return bad(on);
    for (const t of toks.slice(on.next)) {
      // `shared` is left over from an older version, which tracked what had been communicated: ignored.
      if (t.text !== 'shared') return bad(`didn't understand "${t.text}"`);
    }
    dateChanges.push({ id, from: { start: a.start, end: a.end }, to: { start: b.start, end: b.end }, on: on.start, line: ln });
  });

  return {
    text, lines, title, range, today: opts.today ?? today, yearStart, lanes, brand, rules, processName, usesProcess,
    phases, phaseById, visions, initiatives, items, itemById, dateChanges, sections, diagnostics, refDay,
  };
}

/**
 * Splits the flags off the end of an initiative heading's text, in any order:
 * `Title  maybe Jan .. Mar  lanes one  blocked "why"` → base "Title  maybe Jan .. Mar".
 */
export function headingFlags(text: string): { base: string; blocked?: { reason: string }; lanes?: LaneMode } {
  let base = text.trim();
  let blocked: { reason: string } | undefined;
  let lanes: LaneMode | undefined;
  for (;;) {
    const b = /^(.*?)\s+blocked(?:\s+"([^"]*)")?$/.exec(base);
    if (b && !blocked) { base = b[1]!.trim(); blocked = { reason: (b[2] ?? '').trim() }; continue; }
    const l = /^(.*?)\s+lanes\s+(auto|one|split)$/.exec(base);
    if (l && !lanes) { base = l[1]!.trim(); lanes = l[2] as LaneMode; continue; }
    return { base, blocked, lanes };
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
