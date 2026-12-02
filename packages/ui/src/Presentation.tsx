import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  type Day, type Doc, type Issue, addMonths, docRange, docToday, formatIso, formatLong, formatShort,
  itemTitle, parse, parseIso, readTeam, statusOf,
} from '@gantt/core';
import { Avatar, usePhotos } from './pages/people';
import { Chart } from './Chart';
import { computeLayout, isUndecidedVision, setZoom, toggleGroup, type ViewState, type Zoom } from './layout';
import type { Platform, Revision } from './platform';
import type { Theme } from './theme';
import { Icon } from './icons';
import { type BoardCard, COLUMNS, SOON_DAYS, buildBoard, missingWords, shareable } from './overview';
import { PAGE_ROWS, RISK_ROWS, baselineRows, delivered, goalCount, keyDates, netMoves, paginate, pageTitle, rankRisks, spanText, teamOf } from './slides';

interface Slide {
  key: string;
  /** Shown in the top bar and on the dots' tooltips. */
  label: string;
  render: () => ReactNode;
  /** The slide shows a chart, so the Weeks / Months / Quarters switch applies to it. */
  chart?: boolean;
}

/** Cards on one board slide. */
const BOARD_CARDS = 6;

const ZOOMS: Array<[Zoom, string, string]> = [['week', 'Weeks', 'W'], ['month', 'Months', 'M'], ['quarter', 'Quarters', 'Q']];

/** Who the presentation is for: it decides how much detail the slides show. */
export type Audience = 'team' | 'rnd' | 'leadership' | 'customers';

export const AUDIENCES: Array<{ key: Audience; label: string; hint: string }> = [
  { key: 'team', label: 'The team', hint: 'Every phase by week, risks, date changes and ideas not decided yet.' },
  { key: 'rnd', label: 'R&D', hint: 'One line per initiative by month, key dates ahead and risks.' },
  { key: 'leadership', label: 'Leadership', hint: 'Shipped, coming soon and later, with risks and release freezes.' },
  { key: 'customers', label: 'Customers', hint: 'Only what’s ready for them, in the words written for them. Coming soon only with an agreed launch date. Nothing internal.' },
];

/** The slides that suit an audience. Each can still be switched on or off, except for customers. */
export function forAudience(o: PresentOptions, audience: Audience): PresentOptions {
  const none = { overview: false, visions: false, launches: false, risks: false, dateChanges: false, changes: false, undecided: false, board: false };
  switch (audience) {
    case 'team': return { ...o, ...none, audience, overview: true, visions: true, launches: true, risks: true, dateChanges: true, changes: true, undecided: true };
    case 'rnd': return { ...o, ...none, audience, overview: true, visions: true, launches: true, risks: true, dateChanges: true };
    case 'leadership': return { ...o, ...none, audience, board: true, risks: true };
    case 'customers': return { ...o, ...none, audience, board: true };
  }
}

/** What a presentation shows, chosen before it starts. */
export interface PresentOptions {
  /** Who it's for. */
  audience: Audience;
  /** Shipped, coming soon and later: a slide each (leadership and customers). */
  board: boolean;
  /**
   * Where the presentation starts: today, some months back, the day this plan was last presented, or a picked date.
   * Shipped work and recorded date changes are counted from here.
   */
  fromKind: 'today' | 'months' | 'last' | 'date';
  /** Months back, with fromKind 'months'. */
  shipped: number;
  /** ISO date, with fromKind 'date'. */
  fromDate?: string;
  /** Where it ends: some weeks or months ahead, a picked date, or everything planned. */
  toKind: 'weeks' | 'months' | 'date' | 'all';
  /** Months ahead, with toKind 'months'. */
  ahead: number;
  /** Weeks ahead, with toKind 'weeks'. */
  aheadWeeks: number;
  /** ISO date, with toKind 'date'. */
  toDate?: string;
  /** A slide of the logged date changes in the window. */
  dateChanges: boolean;
  overview: boolean;
  visions: boolean;
  launches: boolean;
  risks: boolean;
  changes: boolean;
  undecided: boolean;
}

export const DEFAULT_PRESENT: PresentOptions = {
  audience: 'rnd', board: false, fromKind: 'months', shipped: 3, toKind: 'months', ahead: 6, aheadWeeks: 4,
  overview: true, visions: true, launches: true, risks: true, changes: true, undecided: false, dateChanges: true,
};

/** The day each plan was last presented, so the next one can start from there. */
const LAST = 'roadmap.presented';
function lastPresented(path: string): Day | null {
  try { const v = JSON.parse(localStorage.getItem(LAST) ?? '{}')[path]; return typeof v === 'string' ? parseIso(v) : null; } catch { return null; }
}
function markPresented(path: string, day: Day) {
  try { const all = JSON.parse(localStorage.getItem(LAST) ?? '{}'); all[path] = formatIso(day); localStorage.setItem(LAST, JSON.stringify(all)); } catch { /* not kept: fine */ }
}

/** The window a presentation covers, and how to say it. */
export function presentWindow(o: PresentOptions, today: Day, last: Day | null): { from: Day; to: Day; since: string; until: string } {
  const picked = (iso?: string) => (iso ? parseIso(iso) : null);
  let from = today;
  let since = '';
  if (o.fromKind === 'months' && o.shipped > 0) { from = addMonths(today, -o.shipped); since = `in the last ${months(o.shipped)}`; }
  else if (o.fromKind === 'last' && last !== null && last < today) { from = last; since = `since ${formatShort(last)}`; }
  else if (o.fromKind === 'date' && picked(o.fromDate) !== null && picked(o.fromDate)! < today) { from = picked(o.fromDate)!; since = `since ${formatShort(from)}`; }
  let to = Number.MAX_SAFE_INTEGER;
  let until = 'ahead';
  if (o.toKind === 'months' && o.ahead > 0) { to = addMonths(today, o.ahead + 1) - 1; until = `in the next ${months(o.ahead)}`; }
  else if (o.toKind === 'weeks' && o.aheadWeeks > 0) { to = today + o.aheadWeeks * 7; until = `in the next ${o.aheadWeeks} week${o.aheadWeeks === 1 ? '' : 's'}`; }
  else if (o.toKind === 'date' && picked(o.toDate) !== null && picked(o.toDate)! >= today) { to = picked(o.toDate)!; until = `until ${formatShort(to)}`; }
  return { from, to, since, until };
}

const STORE = 'roadmap.present';
function loadOptions(): PresentOptions {
  try { return { ...DEFAULT_PRESENT, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { return DEFAULT_PRESENT; }
}
function saveOptions(o: PresentOptions) {
  try { localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* not kept: fine */ }
}

const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

const head = (title: ReactNode, meta?: ReactNode) => (
  <header className="slide-head"><h2>{title}</h2>{meta && <p>{meta}</p>}</header>
);

export function Presentation(props: {
  doc: Doc; issues: Issue[]; theme: Theme; logo: string | null; platform: Platform; path: string; onExit: () => void; company?: boolean;
  /** What the roadmap shows right now: the slides show the same (hidden phases stay hidden, finished work as on the roadmap). */
  view?: Pick<ViewState, 'hiddenPhases' | 'showDone'>;
}) {
  const { platform, path } = props;
  const [options, setOptions] = useState<PresentOptions | null>(null);
  const [baseline, setBaseline] = useState<Revision | null>(null);
  useEffect(() => {
    platform.history(path).then((h) => setBaseline(h.find((r) => r.baseline) ?? null)).catch(() => {});
  }, [platform, path]);

  // When this plan was last presented (read once, before this presentation counts as the last one).
  const [last] = useState(() => lastPresented(path));
  if (!options) {
    return (
      <PresentSetup doc={props.doc} hasBaseline={!!baseline} last={last} onCancel={props.onExit}
        onStart={(o) => { saveOptions(o); markPresented(path, docToday(props.doc)); setOptions(o); }} />
    );
  }
  return <Deck {...props} options={options} baseline={baseline} last={last} />;
}

function PresentSetup({ doc, hasBaseline, last, onStart, onCancel }: {
  doc: Doc; hasBaseline: boolean; last: Day | null; onStart: (o: PresentOptions) => void; onCancel: () => void;
}) {
  const [o, setO] = useState<PresentOptions>(() => {
    const saved = loadOptions();
    // "Since last time" needs a last time.
    return saved.fromKind === 'last' && last === null ? { ...saved, fromKind: 'months' } : saved;
  });
  const today = docToday(doc);
  const win = presentWindow(o, today, last);
  const changesInWindow = doc.dateChanges.filter((c) => c.on >= win.from).length;
  const set = (patch: Partial<PresentOptions>) => setO((x) => ({ ...x, ...patch }));
  const hasUndecided = doc.initiatives.some((i) => i.maybe);
  const customers = o.audience === 'customers';
  // Dates only matter to the charts and lists; the boards always look three months back and ahead.
  const dated = o.audience === 'team' || o.audience === 'rnd';
  const missing = useMemo(() => (customers ? missingWords(buildBoard(doc, [], 'external', today)).length : 0), [customers, doc, today]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const checks: Array<{ key: keyof PresentOptions; label: string; hint: string; disabled?: boolean }> = [
    { key: 'board', label: 'Shipped, coming soon and later', hint: 'A slide each, with descriptions, dates and risks' },
    { key: 'overview', label: 'Overview', hint: 'Every goal on one chart' },
    { key: 'visions', label: 'A slide per goal', hint: 'Its initiatives and phases' },
    { key: 'launches', label: 'Key dates ahead', hint: 'Launches, reviews and other one-day events' },
    { key: 'risks', label: 'Risks and blockers', hint: 'Late work and broken rules' },
    { key: 'dateChanges', label: 'Date changes', hint: changesInWindow ? `${changesInWindow} logged date change${changesInWindow === 1 ? '' : 's'} (logged in this window)` : 'No logged date changes in this window', disabled: !changesInWindow },
    { key: 'changes', label: 'Changes since the baseline', hint: hasBaseline ? 'What moved since you marked it' : 'Mark a baseline in History first', disabled: !hasBaseline },
    { key: 'undecided', label: 'Undecided ideas', hint: hasUndecided ? 'On their own slide, never on the charts' : 'This plan has none', disabled: !hasUndecided },
  ];

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <form className="modal present-setup" role="dialog" aria-label="Set up the presentation"
        onSubmit={(e) => { e.preventDefault(); onStart(o); }}>
        <div className="modal-head">
          <h3>Present {doc.title ?? 'the plan'}</h3>
          <button type="button" className="icon-btn close-btn" aria-label="Close" onClick={onCancel}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>

        <fieldset>
          <legend>Who’s in the room?</legend>
          <div className="segmented wrap" role="group" aria-label="Audience">
            {AUDIENCES.map((a) => (
              <button type="button" key={a.key} aria-pressed={o.audience === a.key} onClick={() => setO((x) => forAudience(x, a.key))}>{a.label}</button>
            ))}
          </div>
          <p className="faint small">{AUDIENCES.find((a) => a.key === o.audience)!.hint}</p>
          {customers && missing > 0 && (
            <p className="small callout note">{missing} initiative{missing === 1 ? ' has' : 's have'} no description for customers, so {missing === 1 ? 'it is' : 'they are'} left out. Write one in its details, or mark it internal.</p>
          )}
        </fieldset>

        {dated && <fieldset>
          <legend>Starting from</legend>
          <div className="segmented wrap" role="group">
            {last !== null && last < today && (
              <button type="button" aria-pressed={o.fromKind === 'last'} onClick={() => set({ fromKind: 'last' })}>Last time ({formatShort(last)})</button>
            )}
            <button type="button" aria-pressed={o.fromKind === 'today'} onClick={() => set({ fromKind: 'today' })}>Today</button>
            {[1, 3, 6, 12].map((n) => (
              <button type="button" key={n} aria-pressed={o.fromKind === 'months' && o.shipped === n} onClick={() => set({ fromKind: 'months', shipped: n })}>{n === 1 ? 'Last month' : `Last ${months(n)}`}</button>
            ))}
            <button type="button" aria-pressed={o.fromKind === 'date'} onClick={() => set({ fromKind: 'date', fromDate: o.fromDate ?? formatIso(addMonths(today, -1)) })}>A date…</button>
          </div>
          {o.fromKind === 'date' && (
            <input type="date" className="present-date" aria-label="Start date" value={o.fromDate ?? ''} max={formatIso(today)} onChange={(e) => set({ fromDate: e.target.value })} />
          )}
          <p className="faint small">{win.since ? `Charts start ${formatShort(win.from)}, and a slide lists what shipped ${win.since}.` : 'Charts start today. Shipped work is left out.'}</p>
        </fieldset>}

        {dated && <fieldset>
          <legend>Looking ahead</legend>
          <div className="segmented wrap" role="group">
            {[2, 4, 6].map((n) => (
              <button type="button" key={`w${n}`} aria-pressed={o.toKind === 'weeks' && o.aheadWeeks === n} onClick={() => set({ toKind: 'weeks', aheadWeeks: n })}>{n} weeks</button>
            ))}
            {[3, 6, 12].map((n) => (
              <button type="button" key={`m${n}`} aria-pressed={o.toKind === 'months' && o.ahead === n} onClick={() => set({ toKind: 'months', ahead: n })}>{months(n)}</button>
            ))}
            <button type="button" aria-pressed={o.toKind === 'date'} onClick={() => set({ toKind: 'date', toDate: o.toDate ?? formatIso(addMonths(today, 3)) })}>A date…</button>
            <button type="button" aria-pressed={o.toKind === 'all'} onClick={() => set({ toKind: 'all' })}>Everything</button>
          </div>
          {o.toKind === 'date' && (
            <input type="date" className="present-date" aria-label="End date" value={o.toDate ?? ''} min={formatIso(today)} onChange={(e) => set({ toDate: e.target.value })} />
          )}
          <p className="faint small">{win.to < Number.MAX_SAFE_INTEGER ? `Up to ${formatLong(win.to)}. Work and key dates after that are left out.` : 'Everything that is planned.'}</p>
        </fieldset>}

        {customers ? (
          <p className="faint small">A title slide, then what shipped, what’s coming soon and what’s later: only initiatives with a description for customers. Coming soon needs an agreed launch date with nothing blocking it; the rest goes under Later, without a date. Teams, risks, freezes and internal work stay out.</p>
        ) : <fieldset>
          <legend>Slides</legend>
          <div className="present-checks">
            {checks.map((c) => (
              <label key={c.key} className={c.disabled ? 'disabled' : undefined}>
                <input type="checkbox" checked={!c.disabled && !!o[c.key]} disabled={c.disabled} onChange={(e) => set({ [c.key]: e.target.checked })} />
                <span><b>{c.label}</b><small>{c.hint}</small></span>
              </label>
            ))}
          </div>
        </fieldset>}

        <div className="modal-foot">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary" autoFocus><Icon name="present" size={14} /> Start presenting</button>
        </div>
      </form>
    </div>
  );
}

/** The month header and borders around a chart's rows. */
const CHART_CHROME = 52;

/** Room left for a slide's chart under the title, as the stylesheet sets it (`max-height` on `.slide-chart`). */
function roomHeight(el: HTMLElement): number {
  const h = parseFloat(getComputedStyle(el).maxHeight);
  return Number.isFinite(h) ? h : window.innerHeight - 300;
}

/**
 * A live chart on a slide: hover for details and linked work, click for the full card, open and close groups.
 * The timeline is fitted to the slide's width so the whole window shows, with no work cut off at the right edge.
 * With `fitHeight`, rows shrink (down to half size) so every row fits on the slide too.
 */
function SlideChart({ doc, issues, theme, start, fitHeight }: { doc: Doc; issues: Issue[]; theme: Theme; start: ViewState; fitHeight?: boolean }) {
  const [view, setView] = useState(start);
  // The presentation's Weeks / Months / Quarters switch changes the date scale of the chart on screen.
  useEffect(() => { setView((v) => setZoom(v, start.zoom)); }, [start.zoom]);
  const [selected, setSelected] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The timeline's own width: the slide less the names column (and a scrollbar, when there is one).
    const measure = () => setRoom({ w: Math.floor(el.querySelector('.chart-scroll')?.clientWidth ?? 0), h: roomHeight(el) });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const scroll = el.querySelector('.chart-scroll');
    if (scroll) ro.observe(scroll);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => {
    const fitWidth = room && room.w > 0 ? room.w : undefined;
    const base = computeLayout(doc, { ...view, fitWidth }, issues);
    if (!fitHeight || !room || base.height + CHART_CHROME <= room.h) return base;
    const scale = Math.max(0.5, Math.min(1, (room.h - CHART_CHROME) / base.height));
    return computeLayout(doc, { ...view, fitWidth, scale }, issues);
  }, [doc, view, issues, room, fitHeight]);
  // Esc closes an open card before it ends the presentation.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setSelected(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selected]);
  return (
    <div className="slide-chart" ref={box} style={{ height: layout.height + CHART_CHROME }}>
      <Chart doc={doc} layout={layout} theme={theme} issues={issues} allDeps={false} readOnly scrollToToday={false}
        selected={selected} onSelect={setSelected} onToggle={(id) => setView((v) => toggleGroup(v, id))} />
    </div>
  );
}

function Deck({ doc: fullDoc, issues, theme, logo, platform, path, onExit, company, options, baseline, view, last }: {
  doc: Doc; issues: Issue[]; theme: Theme; logo: string | null; platform: Platform; path: string; onExit: () => void; company?: boolean;
  options: PresentOptions; baseline: Revision | null; view?: Pick<ViewState, 'hiddenPhases' | 'showDone'>; last: Day | null;
}) {
  // The team slide: the plan's people, with their photos.
  const team = useMemo(() => readTeam(fullDoc), [fullDoc]);
  const photos = usePhotos(platform, path, team.people);
  // Slides show what the roadmap shows: phases hidden there are left out everywhere,
  // and finished initiatives only appear when the roadmap shows them too.
  const hidden = view?.hiddenPhases ?? {};
  const showDone = !!view?.showDone;
  const doc = useMemo(() => {
    const keep = (it: Doc['items'][number]) => !hidden[it.phase];
    const finished = (ini: Doc['initiatives'][number]) => !ini.maybe && ini.items.length > 0 && ini.items.every((it) => it.done);
    const inis = fullDoc.initiatives.filter((ini) => showDone || !finished(ini)).map((ini) => ({ ...ini, items: ini.items.filter(keep) }));
    const ids = new Set(inis.map((i) => i.id));
    const items = inis.flatMap((i) => i.items);
    return {
      ...fullDoc,
      initiatives: inis,
      visions: fullDoc.visions.map((v) => ({ ...v, initiatives: v.initiatives.filter((i) => ids.has(i.id)).map((i) => inis.find((x) => x.id === i.id)!) })),
      items,
      itemById: new Map(items.map((it) => [it.id, it])),
    } as Doc;
  }, [fullDoc, hidden, showDone]);
  const [i, setI] = useState(0);
  /** Chosen with the Weeks / Months / Quarters switch; until then each chart slide uses its own scale. */
  const [zoom, setZoomPick] = useState<Zoom | null>(null);

  useEffect(() => {
    platform.setFullscreen(true);
    return () => platform.setFullscreen(false);
  }, [platform]);

  const today = docToday(doc);
  // The stretch of time this presentation covers.
  const { from, to, since, until } = presentWindow(options, today, last);
  const win = { start: from, end: to };
  // Date changes logged since the window starts.
  // One row per item that moved, agreed dates and the biggest moves first.
  const moves = options.dateChanges ? netMoves(fullDoc, fullDoc.dateChanges, from) : [];
  // Events still ahead: anything that happens on one day (a launch, a review, a decision).
  const launches = keyDates(doc, today, to);
  // The soonest one, whatever the list's order.
  const nextDate = launches.reduce<typeof launches[number] | undefined>((a, b) => (!a || b.start < a.start ? b : a), undefined);
  // "What we delivered" is asked for in the setup, so finished work counts here even when the roadmap hides it.
  const shipped = useMemo(() => (since ? delivered(fullDoc, from, hidden) : []), [fullDoc, hidden, since, from]); // eslint-disable-line react-hooks/exhaustive-deps
  // Problems with work the roadmap doesn't show (a hidden phase, a hidden finished initiative) are left out too.
  const risks = rankRisks(doc, issues, today);
  const inWindow = (ini: Doc['initiatives'][number]) => !ini.maybe && (ini.items.some((it) => it.end >= from && it.start <= to)
    || (!!ini.window && ini.window.end >= from && ini.window.start <= to));
  const visions = doc.visions.filter((v) => !isUndecidedVision(v) && v.initiatives.some(inWindow));
  const goals = goalCount(visions);
  const goalsText = `${goals} goal${goals === 1 ? '' : 's'}`;
  const undecided = doc.initiatives.filter((ini) => ini.maybe);
  /** Company view: the plan a goal comes from. */
  const planOf = (visionId: string) => doc.sections?.find((x) => x.visionIds.includes(visionId))?.title;
  const range = docRange(doc);
  const span = spanText(Math.max(from, range.start), Math.min(to, range.end));
  // Company overview: one folded row per team, so every team fits on the slide.
  const teams = company && doc.sections?.length ? doc.sections.map((x, k) => ({ id: `team-${k + 1}`, title: x.title, visionIds: x.visionIds })) : undefined;
  // Customers see only what's ready for them; leadership sees the same board with risks, teams and freezes.
  const external = options.audience === 'customers';
  const board = useMemo(() => (options.board || external ? buildBoard(fullDoc, issues, external ? 'external' : 'high', today, SOON_DAYS) : null), [fullDoc, issues, options.board, external, today]);
  /** The team gets every phase, week by week; everyone else one line per initiative. */
  const goalZoom: Zoom = options.audience === 'team' ? 'week' : 'month';

  const chart = (onlyVision?: string, scale: Zoom = 'month') => (
    <SlideChart doc={doc} issues={issues} theme={theme} fitHeight={!onlyVision} start={{
      zoom: zoom ?? scale, hiddenPhases: hidden, onlyVision, company, hideUndecided: true, window: win, showDone,
      sections: onlyVision ? undefined : teams,
      collapsed: !onlyVision && teams ? Object.fromEntries(teams.map((t) => [`plan:${t.id}`, true])) : {},
    }} />
  );
  /** A list too long for one slide goes on as many as it takes, each titled "(2 of 3)", so nothing is cut. */
  const listSlides = <T,>(s: Slide[], key: string, label: string, rows: T[], size: number, render: (page: T[], title: (t: string) => string) => ReactNode) => {
    const pages = paginate(rows, size);
    pages.forEach((page, k) => s.push({
      key: k ? `${key}-${k + 1}` : key,
      label: pageTitle(label, k, pages.length),
      render: () => render(page, (t) => pageTitle(t, k, pages.length)),
    }));
  };

  /** Shipped, coming soon and later: a slide each (more when there are many), skipping empty ones. */
  const boardSlides = (s: Slide[], mode: 'high' | 'external', cardsOf: (k: 'shipped' | 'soon' | 'later') => BoardCard[], freezes: string) => {
    for (const col of COLUMNS) {
      const cards = cardsOf(col.key);
      if (!cards.length) continue;
      const ext = mode === 'external';
      const meta = ext ? col.externalHint : [col.hint, col.key === 'soon' && freezes ? `Release freezes: ${freezes}` : ''].filter(Boolean).join(' · ');
      listSlides(s, `board-${col.key}`, ext ? col.external : col.title, cards, BOARD_CARDS, (page, title) => (
        <div className="slide">
          {head(title(ext ? col.external : col.title), meta)}
          <div className={`slide-cards${ext ? ' external' : ''}`}>
            {page.map((c) => (
              <div key={c.id} className={`slide-card${c.status ? ` ${c.status.tone}` : ''}`}>
                {c.whenText && <span className="when">{c.whenText}</span>}
                <h3>{c.title}</h3>
                {c.text && <p>{c.text}</p>}
                {!ext && (c.team || c.status) && (
                  <div className="slide-card-meta">{c.team && <span>{c.team}</span>}{c.status && <span className={`tone ${c.status.tone}`}>{c.status.text}</span>}</div>
                )}
                {c.notes.map((n) => <p key={n} className="note">{n}</p>)}
              </div>
            ))}
          </div>
        </div>
      ));
    }
  };

  const slides: Slide[] = useMemo(() => {
    const s: Slide[] = [];
    if (external) {
      s.push({
        key: 'title',
        label: 'Intro',
        render: () => (
          <div className="slide title-slide">
            {logo && <img src={logo} alt="" className="slide-logo" />}
            <h1>What’s new and what’s next</h1>
            <p className="muted">{[doc.brand.name, `Product update · ${formatLong(today)}`].filter(Boolean).join(' · ')}</p>
          </div>
        ),
      });
      if (board) boardSlides(s, board.mode, (k) => shareable(board[k]), '');
      return s;
    }
    s.push({
      key: 'title',
      label: 'Intro',
      render: () => (
        <div className="slide title-slide">
          {logo && <img src={logo} alt="" className="slide-logo" />}
          <h1>{doc.title ?? 'Plan'}</h1>
          <p className="muted">{[doc.brand.name, `As of ${formatLong(today)}`].filter(Boolean).join(' · ')}</p>
          <div className="stats">
            {since && <div><b>{shipped.length}</b><span>shipped {since}</span></div>}
            {teams && <div><b>{teams.length}</b><span>team{teams.length === 1 ? '' : 's'}</span></div>}
            <div><b>{goals}</b><span>goal{goals === 1 ? '' : 's'}</span></div>
            <div><b>{launches.length}</b><span>key date{launches.length === 1 ? '' : 's'} {until}</span></div>
            {options.risks && <div className={risks.length ? 'risk' : undefined}><b>{risks.length}</b><span>risk{risks.length === 1 ? '' : 's'}</span></div>}
          </div>
        </div>
      ),
    });
    if (team.people.length) {
      // Whole goals first, then initiatives, each with the work under it (for its status).
      const leadOf = (id: string) => [
        ...fullDoc.visions.filter((v) => v.lead === id).map((v) => ({ id: `goal:${v.id}`, title: v.title, items: v.initiatives.flatMap((i) => i.items) })),
        ...fullDoc.initiatives.filter((i) => i.lead === id),
      ];
      const top = team.people.filter((p) => /^(sponsor|owner)$/i.test(p.role ?? ''));
      const leads = team.people.filter((p) => !top.includes(p) && leadOf(p.id).length);
      const rest = team.people.filter((p) => !top.includes(p) && !leads.includes(p));
      s.push({
        key: 'team',
        label: 'Team',
        render: () => (
          <div className="slide team-slide">
            <header className="team-slide-head">
              <h2>The team</h2>
              <div className="team-top">
                {top.map((p) => (
                  <div key={p.id} className="team-person">
                    <Avatar person={p} photo={photos[p.id]} size={52} />
                    <span><b>{p.name}</b><small><em>{p.role}</em>{p.title ? ` · ${p.title}` : ''}</small></span>
                  </div>
                ))}
              </div>
            </header>
            {leads.length > 0 && (
              <div className="team-leads">
                {leads.map((p) => (
                  <div key={p.id} className="team-card">
                    <Avatar person={p} photo={photos[p.id]} size={84} />
                    <b>{p.name}</b>
                    {p.title && <span className="muted">{p.title}</span>}
                    <div className="team-card-leads">
                      <small>Leads</small>
                      {leadOf(p.id).map((i) => {
                        const st = statusOf(fullDoc, i.items, issues, today);
                        return <span key={i.id}><b>{i.title}</b><span className={`tone ${st.tone}`}>{st.text}</span></span>;
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {rest.length > 0 && (
              <div className="team-rest">
                <small>{leads.length || top.length ? 'Also on the team' : 'On the team'}</small>
                {rest.map((p) => (
                  <div key={p.id} className="team-person">
                    <Avatar person={p} photo={photos[p.id]} size={40} />
                    <span><b>{p.name}</b><small>{[p.role, p.title].filter(Boolean).join(' · ')}</small></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ),
      });
    }
    // The board has its own Shipped slide.
    if (!board) listSlides(s, 'shipped', 'Shipped', shipped, PAGE_ROWS, (page, title) => (
      <div className="slide">
        {head(title('What we delivered'), `${shipped.length} finished ${since}`)}
        <div className="slide-list">
          {page.map((r) => (
            <div key={r.id} className="slide-row">
              <span className="when">{formatShort(r.when)}</span>
              <span className="what">{r.what}{r.team && <small>{r.team}</small>}</span>
              <span className="tag"><Icon name="check" size={12} /> Done</span>
            </div>
          ))}
        </div>
      </div>
    ));
    if (board) {
      const freezes = board.freezes.map((f) => `${f.name}, ${formatShort(f.start)} – ${formatShort(f.end)}`).join(' · ');
      boardSlides(s, board.mode, (k) => board[k], freezes);
    }
    if (options.overview && visions.length) {
      s.push({ key: 'overview', label: 'Overview', chart: true, render: () => <div className="slide">{head('At a glance', `${span} · ${teams ? `${teams.length} team${teams.length === 1 ? '' : 's'} · ` : ''}${goalsText}`)}{chart(undefined, 'quarter')}</div> });
    }
    if (options.visions) {
      for (const v of visions) {
        const items = v.initiatives.filter(inWindow).flatMap((ini) => ini.items);
        const st = statusOf(doc, items, issues, today);
        const committed = v.initiatives.filter(inWindow).length;
        const dates = items.length ? spanText(Math.max(from, Math.min(...items.map((x) => x.start))), Math.min(to, Math.max(...items.map((x) => x.end)))) : '';
        s.push({
          key: v.id, label: planOf(v.id) ? `${planOf(v.id)} · ${v.title}` : v.title, chart: true,
          render: () => (
            <div className="slide">
              {head(v.title, <>{planOf(v.id) && <span>{planOf(v.id)}</span>}<span className={`tone ${st.tone}`}>{st.text}</span>{dates && <span>{dates}</span>}<span>{committed} initiative{committed === 1 ? '' : 's'}</span></>)}
              {chart(v.id, goalZoom)}
            </div>
          ),
        });
      }
    }
    if (options.launches && nextDate) {
      const count = `${launches.length} key date${launches.length === 1 ? '' : 's'} ${until}`;
      listSlides(s, 'launches', 'Key dates', launches, PAGE_ROWS, (page, title) => (
        <div className="slide">
          {head(title('Key dates ahead'), `${count} · Next: ${itemTitle(doc, nextDate)} on ${formatLong(nextDate.start)}`)}
          <div className="slide-list">
            {page.map((l) => (
              <div key={l.id} className="slide-row">
                <span className="when">{formatShort(l.start)}{l.tentative ? '?' : ''}</span>
                <span className="what">{itemTitle(doc, l)}{company && teamOf(doc, l) && <small>{teamOf(doc, l)}</small>}</span>
                <span className="tag">{l.fixed ? 'Agreed by all stakeholders' : l.tentative ? 'Tentative' : 'Goal'}</span>
              </div>
            ))}
          </div>
        </div>
      ));
    }
    if (options.risks) {
      listSlides(s, 'risks', 'Risks', risks, RISK_ROWS, (page, title) => (
        <div className="slide">
          {head(title('Risks and blockers'), `${risks.length} thing${risks.length === 1 ? '' : 's'} to watch`)}
          <div className="slide-list">
            {page.map((r) => (
              <div key={r.id} className="slide-row">
                <span className="dot" style={{ background: r.severity === 'error' ? theme.risk : theme.watch }} />
                <span className="what">{r.title}<small>{r.detail}</small></span>
              </div>
            ))}
          </div>
        </div>
      ));
    }
    listSlides(s, 'date-changes', 'Date changes', moves, PAGE_ROWS, (page, title) => (
      <div className="slide">
        {head(title('Dates that moved'), `${moves.length} date${moves.length === 1 ? '' : 's'} changed${since ? ` ${since}` : ''}`)}
        <div className="slide-list">
          {page.map((m) => (
            <div key={m.change.id} className="slide-row">
              <span className="what">{m.title}{m.reason && <small>{m.reason}</small>}</span>
              <s>{m.from}</s><b>{m.to}</b>
              <span className={`tag${m.tone === 'same' ? '' : ` ${m.tone}`}`}>{m.shift}</span>
            </div>
          ))}
        </div>
      </div>
    ));
    if (options.changes && baseline) {
      const changes = baselineRows(parse(baseline.text), doc);
      listSlides(s, 'changes', 'Changes', changes, PAGE_ROWS, (page, title) => (
        <div className="slide">
          {head(title(`What changed since “${baseline.baseline}”`), `${changes.length} change${changes.length === 1 ? '' : 's'}`)}
          <div className="slide-list">
            {page.map((c) => (
              <div key={c.key} className="slide-row"><span className="what">{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>
            ))}
          </div>
        </div>
      ));
    }
    if (options.undecided && undecided.length) {
      s.push({
        key: 'undecided',
        label: 'Still deciding',
        render: () => (
          <div className="slide">
            {head('Still deciding', 'Ideas we have not committed to yet')}
            <div className="slide-list">
              {undecided.map((u) => (
                <div key={u.id} className="slide-row"><span className="what">{u.title}</span><span className="tag">{u.maybe?.text ? `Maybe ${u.maybe.text}` : 'No date yet'}</span></div>
              ))}
            </div>
          </div>
        ),
      });
    }
    return s;
  }, [doc, issues, theme, logo, baseline, options, shipped, zoom, board, team, photos]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); setI((n) => Math.min(slides.length - 1, n + 1)); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setI((n) => Math.max(0, n - 1));
      else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(slides.length - 1);
      else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const z = ZOOMS.find(([, , k]) => k.toLowerCase() === e.key.toLowerCase());
        if (z) setZoomPick(z[0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length, onExit]);

  const at = Math.min(i, slides.length - 1);
  const go = (n: number) => setI(Math.max(0, Math.min(slides.length - 1, n)));
  const prev = slides[at - 1];
  const next = slides[at + 1];
  return (
    <div className="presentation" role="dialog" aria-label="Presentation">
      <header className="present-bar">
        <div className="present-where">
          {logo && <img src={logo} alt="" className="logo" />}
          <span aria-live="polite">{String(at + 1).padStart(2, '0')} · {slides[at]!.label}</span>
        </div>
        <nav className="present-dots" aria-label="Slides">
          {slides.map((sl, k) => (
            <button key={sl.key} className="pdot" aria-label={`${k + 1}: ${sl.label}`} aria-current={k === at ? 'step' : undefined} onClick={() => go(k)}>
              <i /><span className="ptip">{sl.label}</span>
            </button>
          ))}
        </nav>
        <div className="present-right">
          {slides[Math.min(i, slides.length - 1)]?.chart && (
            <div className="segmented" role="group" aria-label="Zoom">
              {ZOOMS.map(([z, name, key]) => (
                <button key={z} aria-pressed={(zoom ?? (slides[Math.min(i, slides.length - 1)]!.key === 'overview' ? 'quarter' : 'month')) === z} onClick={() => setZoomPick(z)} title={`${name} (${key})`}>{name}</button>
              ))}
            </div>
          )}
          <span className="present-title">{doc.title}</span>
          <button className="present-exit" onClick={onExit} title="Exit (Esc)"><Icon name="close" size={14} /> Exit</button>
        </div>
      </header>
      <div className="present-track" style={{ transform: `translateX(-${at * 100}%)` }}>
        {slides.map((sl, k) => (
          <section key={sl.key} className="slide-wrap" aria-hidden={k !== at} inert={k !== at ? true : undefined}>
            {Math.abs(k - at) <= 1 ? sl.render() : null}
          </section>
        ))}
      </div>
      <button className="present-side prev" aria-label="Previous slide" disabled={!prev} onClick={() => go(at - 1)}>
        <Icon name="left" size={18} />{prev && <span className="ptip">{prev.label}</span>}
      </button>
      <button className="present-side next" aria-label="Next slide" disabled={!next} onClick={() => go(at + 1)}>
        <Icon name="right" size={18} />{next && <span className="ptip">{next.label}</span>}
      </button>
    </div>
  );
}
