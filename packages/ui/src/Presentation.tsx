import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  type Day, type Doc, type Issue, addMonths, isEvent, countable, docRange, describeChanges, describeDateChange, docToday, formatIso, formatLong, formatShort,
  itemTitle, parse, parseIso, statusOf,
} from '@gantt/core';
import { Chart } from './Chart';
import { computeLayout, isUndecidedVision, toggleGroup, type ViewState } from './layout';
import type { Platform, Revision } from './platform';
import type { Theme } from './theme';
import { Icon } from './icons';

interface Slide {
  key: string;
  /** Shown in the top bar and on the dots' tooltips. */
  label: string;
  render: () => ReactNode;
}

/** What a presentation shows, chosen before it starts. */
export interface PresentOptions {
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
  fromKind: 'months', shipped: 3, toKind: 'months', ahead: 6, aheadWeeks: 4,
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const checks: Array<{ key: keyof PresentOptions; label: string; hint: string; disabled?: boolean }> = [
    { key: 'overview', label: 'Overview', hint: 'Every vision on one chart' },
    { key: 'visions', label: 'A slide per vision', hint: 'Its initiatives and phases' },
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
        </fieldset>

        <fieldset>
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
        </fieldset>

        <fieldset>
          <legend>Slides</legend>
          <div className="present-checks">
            {checks.map((c) => (
              <label key={c.key} className={c.disabled ? 'disabled' : undefined}>
                <input type="checkbox" checked={!c.disabled && !!o[c.key]} disabled={c.disabled} onChange={(e) => set({ [c.key]: e.target.checked })} />
                <span><b>{c.label}</b><small>{c.hint}</small></span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="modal-foot">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary" autoFocus><Icon name="present" size={14} /> Start presenting</button>
        </div>
      </form>
    </div>
  );
}

/** A live chart on a slide: hover for details and linked work, click for the full card, open and close groups. */
function SlideChart({ doc, issues, theme, start }: { doc: Doc; issues: Issue[]; theme: Theme; start: ViewState }) {
  const [view, setView] = useState(start);
  const [selected, setSelected] = useState<string | null>(null);
  const layout = useMemo(() => computeLayout(doc, view, issues), [doc, view, issues]);
  // Esc closes an open card before it ends the presentation.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setSelected(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selected]);
  return (
    <div className="slide-chart" style={{ height: layout.height + 52 }}>
      <Chart doc={doc} layout={layout} theme={theme} issues={issues} allDeps={false} readOnly scrollToToday={false}
        selected={selected} onSelect={setSelected} onToggle={(id) => setView((v) => toggleGroup(v, id))} />
    </div>
  );
}

function Deck({ doc: fullDoc, issues, theme, logo, platform, onExit, company, options, baseline, view, last }: {
  doc: Doc; issues: Issue[]; theme: Theme; logo: string | null; platform: Platform; onExit: () => void; company?: boolean;
  options: PresentOptions; baseline: Revision | null; view?: Pick<ViewState, 'hiddenPhases' | 'showDone'>; last: Day | null;
}) {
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

  useEffect(() => {
    platform.setFullscreen(true);
    return () => platform.setFullscreen(false);
  }, [platform]);

  const today = docToday(doc);
  // The stretch of time this presentation covers.
  const { from, to, since, until } = presentWindow(options, today, last);
  const win = { start: from, end: to };
  // Date changes logged since the window starts.
  const moves = options.dateChanges ? fullDoc.dateChanges.filter((c) => c.on >= from).map((c) => describeDateChange(fullDoc, c)) : [];
  // Events: anything that happens on one day (a launch, a review, a decision).
  const launches = doc.items
    .filter((it) => isEvent(doc, it) && it.start >= today && it.start <= to)
    .sort((a, b) => a.start - b.start);
  const shipped = useMemo(() => {
    if (!since) return [];
    // "What we delivered" is asked for in the setup, so finished work counts here even when the roadmap hides it.
    const rows: Array<{ id: string; when: Day; what: string }> = fullDoc.items
      .filter((it) => !hidden[it.phase] && isEvent(fullDoc, it) && it.start < today && it.start >= from)
      .map((it) => ({ id: it.id, when: it.start, what: itemTitle(fullDoc, it) }));
    // Finished initiatives without a key date of their own still count.
    for (const ini of fullDoc.initiatives) {
      if (ini.maybe || !ini.items.length || !ini.items.every((it) => it.done) || ini.items.some((it) => isEvent(fullDoc, it))) continue;
      const end = Math.max(...ini.items.map((it) => it.end));
      if (end >= from && end < today) rows.push({ id: `#${ini.id}`, when: end, what: ini.title });
    }
    return rows.sort((a, b) => b.when - a.when);
  }, [fullDoc, hidden, since, from, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Problems with work the roadmap doesn't show (a hidden phase, a hidden finished initiative) are left out too.
  const risks = countable(issues).filter((x) => (x.severity === 'error' || x.severity === 'warning') && (!x.itemId || doc.itemById.has(x.itemId)));
  const inWindow = (ini: Doc['initiatives'][number]) => !ini.maybe && (ini.items.some((it) => it.end >= from && it.start <= to)
    || (!!ini.window && ini.window.end >= from && ini.window.start <= to));
  const visions = doc.visions.filter((v) => !isUndecidedVision(v) && v.initiatives.some(inWindow));
  const undecided = doc.initiatives.filter((ini) => ini.maybe);
  /** Company view: the plan a goal comes from. */
  const planOf = (visionId: string) => doc.sections?.find((x) => x.visionIds.includes(visionId))?.title;
  const range = docRange(doc);
  const span = `${formatShort(Math.max(from, range.start))} – ${formatShort(Math.min(to, range.end))}`;

  const chart = (onlyVision?: string, zoom: 'month' | 'quarter' = 'month') => (
    <SlideChart doc={doc} issues={issues} theme={theme} start={{
      zoom, collapsed: {}, hiddenPhases: hidden, onlyVision, company, hideUndecided: true, window: win, showDone, minWidth: 900,
    }} />
  );

  const slides: Slide[] = useMemo(() => {
    const s: Slide[] = [];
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
            <div><b>{visions.length}</b><span>vision{visions.length === 1 ? '' : 's'}</span></div>
            <div><b>{launches.length}</b><span>key date{launches.length === 1 ? '' : 's'} {until}</span></div>
            {options.risks && <div className={risks.length ? 'risk' : undefined}><b>{risks.length}</b><span>risk{risks.length === 1 ? '' : 's'}</span></div>}
          </div>
        </div>
      ),
    });
    if (shipped.length) {
      s.push({
        key: 'shipped',
        label: 'Shipped',
        render: () => (
          <div className="slide">
            {head('What we delivered', since.charAt(0).toUpperCase() + since.slice(1))}
            <div className="slide-list">
              {shipped.slice(0, 8).map((r) => (
                <div key={r.id} className="slide-row">
                  <span className="when">{formatShort(r.when)}</span>
                  <span className="what">{r.what}</span>
                  <span className="tag"><Icon name="check" size={12} /> Done</span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (options.overview && visions.length) {
      s.push({ key: 'overview', label: 'Overview', render: () => <div className="slide">{head('At a glance', `${span} · ${visions.length} vision${visions.length === 1 ? '' : 's'}`)}{chart(undefined, 'quarter')}</div> });
    }
    if (options.visions) {
      for (const v of visions) {
        const items = v.initiatives.filter(inWindow).flatMap((ini) => ini.items);
        const st = statusOf(doc, items, issues, today);
        const committed = v.initiatives.filter(inWindow).length;
        const dates = items.length ? `${formatShort(Math.max(from, Math.min(...items.map((x) => x.start))))} – ${formatShort(Math.min(to, Math.max(...items.map((x) => x.end))))}` : '';
        s.push({
          key: v.id, label: planOf(v.id) ? `${planOf(v.id)} · ${v.title}` : v.title,
          render: () => (
            <div className="slide">
              {head(v.title, <>{planOf(v.id) && <span>{planOf(v.id)}</span>}<span className={`tone ${st.tone}`}>{st.text}</span>{dates && <span>{dates}</span>}<span>{committed} initiative{committed === 1 ? '' : 's'}</span></>)}
              {chart(v.id, 'month')}
            </div>
          ),
        });
      }
    }
    if (options.launches && launches.length) {
      s.push({
        key: 'launches',
        label: 'Key dates',
        render: () => (
          <div className="slide">
            {head('Key dates ahead', `Next: ${itemTitle(doc, launches[0]!)} on ${formatLong(launches[0]!.start)}`)}
            <div className="slide-list">
              {launches.slice(0, 8).map((l) => (
                <div key={l.id} className="slide-row">
                  <span className="when">{formatShort(l.start)}{l.tentative ? '?' : ''}</span>
                  <span className="what">{itemTitle(doc, l)}</span>
                  <span className="tag">{l.fixed ? 'Agreed by all stakeholders' : l.tentative ? 'Tentative' : 'Goal'}</span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (options.risks && risks.length) {
      s.push({
        key: 'risks',
        label: 'Risks',
        render: () => (
          <div className="slide">
            {head('Risks and blockers', `${risks.length} thing${risks.length === 1 ? '' : 's'} to watch`)}
            <div className="slide-list">
              {risks.slice(0, 6).map((r) => (
                <div key={r.id} className="slide-row">
                  <span className="dot" style={{ background: r.severity === 'error' ? theme.risk : theme.watch }} />
                  <span className="what">{r.title}<small>{r.detail}</small></span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (moves.length) {
      s.push({
        key: 'date-changes',
        label: 'Date changes',
        render: () => (
          <div className="slide">
            {head('Dates that moved', `${moves.length} date${moves.length === 1 ? '' : 's'} changed${since ? ` ${since}` : ''}`)}
            <div className="slide-list">
              {moves.slice(0, 8).map((m) => (
                <div key={m.change.line} className="slide-row">
                  <span className="what">{m.title}</span>
                  <s>{m.from}</s><b>{m.to}</b>
                  <span className={`tag${m.days > 0 ? ' later' : m.days < 0 ? ' earlier' : ''}`}>{m.shift}</span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (options.changes && baseline) {
      const changes = describeChanges(parse(baseline.text), doc);
      if (changes.length) {
        s.push({
          key: 'changes',
          label: 'Changes',
          render: () => (
            <div className="slide">
              {head(`What changed since “${baseline.baseline}”`)}
              <div className="slide-list">
                {changes.slice(0, 8).map((c, k) => (
                  <div key={k} className="slide-row"><span className="what">{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>
                ))}
              </div>
            </div>
          ),
        });
      }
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
  }, [doc, issues, theme, logo, baseline, options, shipped]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); setI((n) => Math.min(slides.length - 1, n + 1)); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setI((n) => Math.max(0, n - 1));
      else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(slides.length - 1);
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
