/**
 * The high-level views: what shipped, what's coming soon and what's later, one card per initiative.
 *
 * "High level" is for leadership and stakeholders inside the company: each card has its description, team, exact
 * date and anything at risk, with freezes and launches on a strip of what's ahead. How far back and ahead it
 * looks is set with a slider (a month by default).
 * "External" is for customers: only initiatives that are not internal or undecided, in the words written for
 * customers (`public "…"`), with months instead of days and nothing about risks, teams or freezes.
 *
 * Worked out without React so the app, exports and presentations agree, and so it can be tested.
 */
import { type Day, type Doc, type Initiative, type Issue, type Item, MONTHS, MONTHS_LONG, addMonths, blockedItems, formatShort, startOfMonth, initiativeStatus, isEvent, predecessors, ymd } from '@gantt/core';
import { healthIssues } from './health';

export type BoardMode = 'high' | 'external';
export type Column = 'shipped' | 'soon' | 'later';

/** External (and customer decks): shipped means the last this many days, coming soon the next this many. */
export const SOON_DAYS = 90;

/**
 * How far back and ahead the High level view looks: the stops on its slider. Shipped is the last reach of days,
 * coming soon the next. External and customer decks keep three months (SOON_DAYS).
 */
export const REACHES: Array<{ days: number; label: string }> = [
  { days: 14, label: '2 weeks' }, { days: 30, label: 'month' }, { days: 61, label: '2 months' },
  { days: 91, label: '3 months' }, { days: 182, label: '6 months' }, { days: 365, label: 'year' },
];
/** High level looks a month back and a month ahead unless someone moves the slider. */
export const DEFAULT_REACH = 30;
/** The slider stop nearest to a number of days. */
export function reachStop(days: number): number {
  let best = 0;
  REACHES.forEach((r, k) => { if (Math.abs(r.days - days) < Math.abs(REACHES[best]!.days - days)) best = k; });
  return best;
}
/** "month", "2 weeks"…: for "Last month", "Next 2 weeks". */
export const reachLabel = (days: number) => REACHES[reachStop(days)]!.label;
/** "1 month", "2 weeks", "1 year": the slider's reading. */
export const reachText = (days: number) => { const l = reachLabel(days); return /^\d/.test(l) ? l : `1 ${l}`; };

/** The small text beside a column's title. */
export function columnHint(board: Board, col: Column): string {
  const c = COLUMNS.find((x) => x.key === col)!;
  if (board.mode === 'external') return c.externalHint;
  if (col === 'later') return c.hint;
  return `${col === 'shipped' ? 'Last' : 'Next'} ${reachLabel(board.reach)}`;
}

export const COLUMNS: Array<{ key: Column; title: string; external: string; hint: string; externalHint: string }> = [
  { key: 'shipped', title: 'Shipped', external: 'Just shipped', hint: 'Last three months', externalHint: 'Available now' },
  { key: 'soon', title: 'Coming soon', external: 'Coming soon', hint: 'Next three months', externalHint: 'In the next few months' },
  { key: 'later', title: 'Later', external: 'Later', hint: 'After that, or not dated yet', externalHint: 'What we’re working towards' },
];

export interface BoardCard {
  /** The initiative's id. */
  id: string;
  title: string;
  column: Column;
  /** What it is: the description (high level) or the words written for customers (external). */
  text?: string;
  /** Company view: the team (plan) it comes from. High level only. */
  team?: string;
  goal: string;
  /** The day it shipped, or its next launch (else the end of its work). */
  when?: Day;
  /** "Dec 17" (high level) or "December" (external). Empty when there is no date worth showing. */
  whenText: string;
  /** High level: how it's going, when there is something to say ("At risk", "On track"). */
  status?: { tone: 'ok' | 'watch' | 'risk'; text: string };
  /**
   * High level: what's wrong, one line each, worst first: its own problems, then those of the work before it in the
   * dependency chain that hold it up. All of them, for the chip's hover; inline lists show the first two (NOTES_SHOWN).
   */
  notes: string[];
  /** Not committed to yet (`maybe`). */
  undecided: boolean;
  /** External: no customer words yet, so customers don't see it. Only shown to the person editing the plan. */
  needsWords: boolean;
}

export interface Board {
  mode: BoardMode;
  today: Day;
  /** The end of "coming soon". */
  horizon: Day;
  /** How many days back "shipped" and ahead "coming soon" reach. */
  reach: number;
  shipped: BoardCard[];
  soon: BoardCard[];
  later: BoardCard[];
  /** High level: release freezes between today and the horizon. */
  freezes: Array<{ name: string; start: Day; end: Day }>;
  /** External: initiatives left out because they are internal or undecided. */
  heldBack: number;
}

/** How many of a card's notes are written out on slides and exported pages; the board's hover lists them all. */
export const NOTES_SHOWN = 2;

/** Open work before an initiative's items in the dependency chain, all the way back, not counting its own. */
export function upstreamItems(doc: Doc, ini: Initiative): Item[] {
  const own = new Set(ini.items.map((it) => it.id));
  const seen = new Set<string>();
  const out: Item[] = [];
  const queue = [...ini.items];
  while (queue.length) {
    for (const p of predecessors(doc, queue.pop()!)) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      queue.push(p);
      if (!own.has(p.id) && !p.done) out.push(p);
    }
  }
  return out;
}

/** Where an initiative goes, and the day that puts it there. Null: finished too long ago to mention. */
export function placeOf(doc: Doc, ini: Initiative, today: Day, reach = SOON_DAYS): { column: Column; when?: Day } | null {
  const horizon = today + reach;
  if (ini.maybe) return { column: 'later', when: ini.maybe.start };
  if (!ini.items.length) {
    if (!ini.window) return { column: 'later' };
    return { column: ini.window.end <= horizon ? 'soon' : 'later', when: ini.window.end };
  }
  const events = ini.items.filter((it) => isEvent(doc, it));
  const open = ini.items.filter((it) => !it.done);
  if (!open.length) {
    // Shipped on its last launch, or when its last piece of work ended.
    const when = Math.max(...(events.length ? events.map((e) => e.start) : ini.items.map((it) => it.end)));
    return when >= today - reach ? { column: 'shipped', when } : null;
  }
  // Its next launch decides; without one, the end of the work still open (a late one counts as soon).
  const next = events.filter((e) => !e.done).sort((a, b) => a.start - b.start)[0];
  const when = next ? next.start : Math.max(...open.map((it) => it.end));
  return { column: when <= horizon ? 'soon' : 'later', when };
}

/**
 * External only: is it safe to tell customers it's coming soon? Only with an agreed (`fixed`) date for its general
 * availability (its last launch) in the next three months, and nothing blocking it or the work it waits on.
 * Returns that launch day, or null: customers then see it under Later, with no date.
 */
export function promisedLaunch(doc: Doc, ini: Initiative, today: Day): Day | null {
  const launches = ini.items.filter((it) => isEvent(doc, it)).sort((a, b) => a.start - b.start);
  const ga = launches[launches.length - 1];
  if (!ga || ga.done || !ga.fixed || ga.start > today + SOON_DAYS) return null;
  if (ini.blocked) return null;
  const held = blockedItems(doc);
  return ini.items.some((it) => held.has(it.id)) ? null : ga.start;
}

/** "December", or "January 2027" when it isn't this year. */
export function monthText(day: Day, today: Day): string {
  const { year, month0 } = ymd(day);
  return year === ymd(today).year ? MONTHS_LONG[month0]! : `${MONTHS_LONG[month0]} ${year}`;
}

/** `reach`: High level only, how many days back and ahead it looks (default a month). External always keeps three months. */
export function buildBoard(doc: Doc, issues: Issue[], mode: BoardMode, today: Day, reach = DEFAULT_REACH): Board {
  if (mode === 'external') reach = SOON_DAYS;
  const horizon = today + reach;
  const external = mode === 'external';
  const problems = healthIssues(issues).filter((x) => !x.causeOf);
  const cards: BoardCard[] = [];
  let heldBack = 0;
  for (const ini of doc.initiatives) {
    let place = placeOf(doc, ini, today, reach);
    if (!place) continue;
    if (external && (ini.internal || ini.maybe)) { heldBack++; continue; }
    // Customers hear "coming soon" only for an agreed general availability with nothing blocking it.
    if (external && place.column === 'soon') {
      const day = promisedLaunch(doc, ini, today);
      place = day === null ? { column: 'later', when: place.when } : { column: 'soon', when: day };
    }
    const vision = doc.visions.find((v) => v.id === ini.visionId);
    const card: BoardCard = {
      id: ini.id, title: ini.title, column: place.column, goal: vision?.title ?? '', when: place.when, whenText: '',
      notes: [], undecided: !!ini.maybe, needsWords: false,
    };
    if (external) {
      card.text = ini.public;
      card.needsWords = !ini.public;
      // Months, and nothing for later: a promise of a day is what customers remember.
      if (place.when !== undefined && place.column !== 'later') card.whenText = monthText(place.when, today);
    } else {
      card.text = ini.description;
      card.team = doc.sections.find((x) => x.visionIds.includes(ini.visionId))?.title;
      card.whenText = ini.maybe ? (ini.maybe.text ? `Undecided · maybe ${ini.maybe.text}` : 'Undecided')
        : place.when !== undefined ? formatShort(place.when) : 'Not dated yet';
      if (place.column !== 'shipped' && !ini.maybe) {
        const mine = problems.filter((x) => x.initiativeId === ini.id || (x.itemId && ini.items.some((it) => it.id === x.itemId)));
        // What holds it up from further back: problems on earlier work, and any blocked initiative that work is in.
        const before = upstreamItems(doc, ini);
        const beforeIds = new Set(before.map((it) => it.id));
        const beforeInis = new Set(before.map((it) => it.initiativeId));
        const inherited = problems.filter((x) => !mine.includes(x)
          && ((x.itemId && beforeIds.has(x.itemId)) || (x.kind === 'blocked' && x.initiativeId && beforeInis.has(x.initiativeId))));
        const worstFirst = (xs: Issue[]) => [...xs.filter((x) => x.severity === 'error'), ...xs.filter((x) => x.severity !== 'error')];
        card.notes = [...new Set([...worstFirst(mine), ...worstFirst(inherited)].map((x) => x.title))];
        const st = initiativeStatus(doc, ini, issues, today);
        card.status = st.tone === 'risk' ? { tone: 'risk', text: 'At risk' }
          : st.tone === 'watch' ? { tone: 'watch', text: mine.some((x) => x.kind === 'freeze') ? 'In a freeze' : 'Needs a look' }
            : { tone: 'ok', text: 'On track' };
        // A chip that isn't "On track" always says why on hover, even when the reason isn't a listed problem
        // ("Waiting on Legal", a blocked initiative upstream): the status's own words lead.
        if (st.tone === 'risk' || st.tone === 'watch') card.notes = [...new Set([st.text, ...card.notes])];
      }
    }
    cards.push(card);
  }
  const by = (c: Column, order: (a: BoardCard, b: BoardCard) => number) => cards.filter((x) => x.column === c).sort(order);
  const undated = Number.MAX_SAFE_INTEGER;
  return {
    mode, today, horizon, reach,
    shipped: by('shipped', (a, b) => (b.when ?? 0) - (a.when ?? 0)),
    soon: by('soon', (a, b) => (a.when ?? undated) - (b.when ?? undated)),
    // Committed work first, then what's still undecided; each by date, undated last.
    later: by('later', (a, b) => Number(a.undecided) - Number(b.undecided) || (a.when ?? undated) - (b.when ?? undated)),
    freezes: external ? [] : doc.freezes.filter((f) => f.end >= today && f.start <= horizon).map(({ name, start, end }) => ({ name, start, end })),
    heldBack,
  };
}

/** The cards customers see: those with words written for them. */
export function shareable(cards: BoardCard[]): BoardCard[] {
  return cards.filter((c) => !c.needsWords);
}

/** External: initiatives customers would see but for missing words. */
export function missingWords(board: Board): BoardCard[] {
  return [...board.shipped, ...board.soon, ...board.later].filter((c) => c.needsWords);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * The board as one self-contained HTML page, to send or post. External pages carry only what customers see: no plan
 * text, no internal items, no cards still waiting for customer words.
 */
export function boardHtml(board: Board, o: { title: string; brand?: string; logo?: string | null; font?: string }): string {
  const external = board.mode === 'external';
  const { month0, year } = ymd(board.today);
  const kicker = external ? `Product updates · ${MONTHS_LONG[month0]} ${year}` : `Roadmap overview · as of ${formatShort(board.today)}, ${year}`;
  const tone = { ok: ['#F0FDF4', '#15803D'], watch: ['#FFFBEB', '#B45309'], risk: ['#FEF2F2', '#B91C1C'] } as const;
  const card = (c: BoardCard) => `<article class="card">
${c.whenText ? `<span class="when">${esc(c.whenText)}</span>` : ''}<h3>${esc(c.title)}</h3>
${c.text ? `<p>${esc(c.text)}</p>` : ''}${external ? '' : `<div class="meta">${[c.team, c.goal].filter(Boolean).map((x) => `<span>${esc(x!)}</span>`).join('<span>·</span>')}${c.status ? `<span class="chip" style="background:${tone[c.status.tone][0]};color:${tone[c.status.tone][1]}">${esc(c.status.text)}</span>` : ''}</div>${c.notes.slice(0, NOTES_SHOWN).map((n) => `<p class="note">${esc(n)}</p>`).join('')}`}
</article>`;
  const cols = COLUMNS.map((col) => {
    const cards = external ? shareable(board[col.key]) : board[col.key];
    if (external && !cards.length) return '';
    return `<section><h2>${external ? col.external : col.title}</h2><p class="sub">${columnHint(board, col.key)}</p>
${cards.map(card).join('\n') || '<p class="empty">Nothing here yet.</p>'}</section>`;
  }).join('\n');
  const freezes = board.freezes.map((f) => `<li>${esc(f.name)}: ${formatShort(f.start)} – ${formatShort(f.end)}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<style>
body{margin:0;font-family:${o.font ? `"${esc(o.font)}", ` : ''}Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#18181B;background:#fff}
main{max-width:1200px;margin:0 auto;padding:48px 24px 56px}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:20px;margin-bottom:40px}
.kicker{font-size:13px;font-weight:500;color:#71717A}
h1{margin:8px 0 0;font-size:36px;line-height:1.1;letter-spacing:-.02em}
header img{max-height:56px;max-width:200px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:28px;align-items:start}
section{display:flex;flex-direction:column;gap:12px}
h2{margin:0;font-size:22px;letter-spacing:-.01em}
.sub{margin:-8px 0 4px;font-size:13px;color:#71717A}
.card{border-radius:14px;padding:20px;background:#FAFAF9;display:flex;flex-direction:column;gap:8px}
.card h3{margin:0;font-size:17px;line-height:1.3}
.card p{margin:0;font-size:14px;line-height:1.55;color:#52525B}
.card .note{font-size:12px;color:#92400E;background:#FFFBEB;border-radius:8px;padding:6px 10px}
.when{font-size:12px;font-weight:500;color:#71717A}
.meta{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:12px;color:#71717A}
.chip{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:500}
.empty{font-size:13px;color:#71717A}
.freezes{margin:32px 0 0;padding:16px 0 0;border-top:1px solid #ECECEC;font-size:13px;color:#52525B}
footer{margin-top:40px;padding-top:16px;border-top:1px solid #ECECEC;font-size:12px;color:#71717A}
</style></head>
<body><main>
<header><div><div class="kicker">${esc([o.brand, kicker].filter(Boolean).join(' · '))}</div><h1>${esc(external ? 'What’s new and what’s next' : o.title)}</h1></div>${o.logo ? `<img src="${esc(o.logo)}" alt="">` : ''}</header>
<div class="grid">${cols}</div>
${freezes ? `<div class="freezes"><b>Release freezes ahead</b><ul>${freezes}</ul></div>` : ''}
${external ? '<footer>Plans can change. Dates are our current best estimate.</footer>' : ''}
</main></body></html>
`;
}

/** A launch on the strip of what's ahead: where its diamond sits, and the row and side its name goes on. */
export interface StripLabel { id: string; title: string; tone: 'ok' | 'watch' | 'risk'; whenText: string; x: number; row: number; side: 'right' | 'left'; w: number }

/** Roughly how wide a name is at 11px, so names can be kept apart without measuring the page. */
const labelWidth = (s: string) => Math.ceil(s.length * 6.1) + 10;

/**
 * Lays out the strip's names so none overlap: each goes on the lowest row (counted up from the line) where it fits,
 * starting at its diamond, or ending at it when there is no room to the right. A name's line runs down from its row
 * to its diamond, so no name may sit across another's line either.
 */
export function stripLabels(board: Board, width: number): { labels: StripLabel[]; rows: number } {
  const span = board.horizon - board.today;
  const taken: Array<Array<{ from: number; to: number; x: number }>> = [];
  const placed: StripLabel[] = [];
  const clear = (row: number, a: number, b: number) => (taken[row] ?? []).every((t) => b <= t.from || a >= t.to);
  // Right to left, so earlier launches climb above later ones and no name sits across a later launch's line.
  const cards = board.soon.filter((c) => c.when !== undefined && c.when >= board.today && c.when <= board.horizon);
  for (const c of [...cards].reverse()) {
    const x = Math.round(((c.when! - board.today) / span) * width);
    const w = labelWidth(c.title);
    const side: StripLabel['side'] = x + w <= width ? 'right' : 'left';
    const [from, to] = side === 'right' ? [x - 4, x + w] : [x - w, x + 4];
    // Its name fits; no lower name covers its line; it covers no line coming down from higher up. Launches on the
    // same day share one line. A name that can't meet all that (rare) only has to fit.
    const lineFree = (row: number) => taken.slice(0, row).every((r) => r.every((t) => t.x === x || x <= t.from - 3 || x >= t.to + 3));
    const coversLine = (row: number) => placed.some((l) => l.row > row && l.x !== x && l.x > from - 3 && l.x < to + 3);
    const ok = (row: number, strict: boolean) => clear(row, from, to) && (!strict || (lineFree(row) && !coversLine(row)));
    const top = taken.length + 1;
    let row = 0;
    while (row < top && !ok(row, true)) row++;
    if (row === top && !ok(row, true)) { row = 0; while (!ok(row, false)) row++; }
    (taken[row] ??= []).push({ from, to, x });
    placed.push({ id: c.id, title: c.title, tone: c.status?.tone ?? 'ok', whenText: c.whenText, x, row, side, w });
  }
  return { labels: placed.reverse(), rows: taken.length };
}

/**
 * Dates along the strip's line: weekly for a month or two ahead, the first of each month further out, and every
 * other month for a year. Today is always the first.
 */
export function stripTicks(board: Board): Array<{ day: Day; label: string; at: number }> {
  const span = board.horizon - board.today;
  const out: Array<{ day: Day; label: string; at: number }> = [{ day: board.today, label: 'Today', at: 0 }];
  const minGap = span / 12;
  const add = (day: Day, label: string) => {
    if (day - board.today < minGap || board.horizon - day < 0) return;
    out.push({ day, label, at: (day - board.today) / span });
  };
  if (span <= 70) {
    // Mondays (weekday 1).
    let d = board.today + 1;
    while (ymd(d).weekday !== 1) d++;
    for (; d <= board.horizon; d += 7) add(d, formatShort(d));
  } else {
    const step = span > 200 ? 2 : 1;
    let k = 0;
    for (let d = startOfMonth(addMonths(board.today, 1)); d <= board.horizon; d = startOfMonth(addMonths(d, 1)), k++) {
      if (k % step) continue;
      const { month0, year } = ymd(d);
      add(d, month0 === 0 ? `Jan ${year}` : MONTHS[month0]!);
    }
  }
  return out;
}
