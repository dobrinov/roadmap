/**
 * The high-level views: what shipped, what's coming soon and what's later, one card per initiative.
 *
 * "High level" is for leadership and stakeholders inside the company: each card has its description, team, exact
 * date and anything at risk, with freezes and launches on a strip of the next three months.
 * "External" is for customers: only initiatives that are not internal or undecided, in the words written for
 * customers (`public "…"`), with months instead of days and nothing about risks, teams or freezes.
 *
 * Worked out without React so the app, exports and presentations agree, and so it can be tested.
 */
import { type Day, type Doc, type Initiative, type Issue, MONTHS_LONG, formatShort, initiativeStatus, isEvent, ymd } from '@gantt/core';
import { healthIssues } from './health';

export type BoardMode = 'high' | 'external';
export type Column = 'shipped' | 'soon' | 'later';

/** Shipped means finished in the last this many days; coming soon means due in the next this many. */
export const SHIPPED_DAYS = 90;
export const SOON_DAYS = 90;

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
  /** High level: what's wrong, one line each, worst first. */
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
  shipped: BoardCard[];
  soon: BoardCard[];
  later: BoardCard[];
  /** High level: release freezes between today and the horizon. */
  freezes: Array<{ name: string; start: Day; end: Day }>;
  /** External: initiatives left out because they are internal or undecided. */
  heldBack: number;
}

/** Where an initiative goes, and the day that puts it there. Null: finished too long ago to mention. */
export function placeOf(doc: Doc, ini: Initiative, today: Day): { column: Column; when?: Day } | null {
  const horizon = today + SOON_DAYS;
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
    return when >= today - SHIPPED_DAYS ? { column: 'shipped', when } : null;
  }
  // Its next launch decides; without one, the end of the work still open (a late one counts as soon).
  const next = events.filter((e) => !e.done).sort((a, b) => a.start - b.start)[0];
  const when = next ? next.start : Math.max(...open.map((it) => it.end));
  return { column: when <= horizon ? 'soon' : 'later', when };
}

/** "December", or "January 2027" when it isn't this year. */
export function monthText(day: Day, today: Day): string {
  const { year, month0 } = ymd(day);
  return year === ymd(today).year ? MONTHS_LONG[month0]! : `${MONTHS_LONG[month0]} ${year}`;
}

export function buildBoard(doc: Doc, issues: Issue[], mode: BoardMode, today: Day): Board {
  const horizon = today + SOON_DAYS;
  const external = mode === 'external';
  const problems = healthIssues(issues).filter((x) => !x.causeOf);
  const cards: BoardCard[] = [];
  let heldBack = 0;
  for (const ini of doc.initiatives) {
    const place = placeOf(doc, ini, today);
    if (!place) continue;
    if (external && (ini.internal || ini.maybe)) { heldBack++; continue; }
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
        const worst = [...mine.filter((x) => x.severity === 'error'), ...mine.filter((x) => x.severity !== 'error')];
        card.notes = [...new Set(worst.map((x) => x.title))].slice(0, 2);
        const st = initiativeStatus(doc, ini, issues, today);
        card.status = st.tone === 'risk' ? { tone: 'risk', text: 'At risk' }
          : st.tone === 'watch' ? { tone: 'watch', text: mine.some((x) => x.kind === 'freeze') ? 'In a freeze' : 'Needs a look' }
            : { tone: 'ok', text: 'On track' };
      }
    }
    cards.push(card);
  }
  const by = (c: Column, order: (a: BoardCard, b: BoardCard) => number) => cards.filter((x) => x.column === c).sort(order);
  const undated = Number.MAX_SAFE_INTEGER;
  return {
    mode, today, horizon,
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
${c.text ? `<p>${esc(c.text)}</p>` : ''}${external ? '' : `<div class="meta">${[c.team, c.goal].filter(Boolean).map((x) => `<span>${esc(x!)}</span>`).join('<span>·</span>')}${c.status ? `<span class="chip" style="background:${tone[c.status.tone][0]};color:${tone[c.status.tone][1]}">${esc(c.status.text)}</span>` : ''}</div>${c.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}`}
</article>`;
  const cols = COLUMNS.map((col) => {
    const cards = external ? shareable(board[col.key]) : board[col.key];
    if (external && !cards.length) return '';
    return `<section><h2>${external ? col.external : col.title}</h2><p class="sub">${external ? col.externalHint : col.hint}</p>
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
