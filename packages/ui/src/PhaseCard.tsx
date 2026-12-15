import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Day, Doc, Issue, Item, Phase } from '@gantt/core';
import { docToday, earliestAfter, formatShort, isEvent, itemTitle, phaseColors, rippleDates, setDatesOf, setItemLabel, setItemPhase } from '@gantt/core';
import { depTone, slackText } from './Marks';
import { type Theme, themedColors } from './theme';
import { Icon } from './icons';
import { Questions } from './Questions';
import { DateField } from './Inspector';

/** Something linked to the card's phase: what it waits on (ends) or what waits on it (starts), and the days to spare. */
export interface LinkedItem { id: string; title: string; done: boolean; ev: boolean; color: string; border: string; slack: number; when: string }

/** What the chart knows about the selected phase. */
export interface PhaseInfo {
  item: Item;
  ph: Phase;
  c: { soft: string; text: string; border: string; fill: string };
  facts: Array<{ k: string; v: string; tone?: 'risk' | 'watch'; issue?: Issue }>;
  weeks: number;
  after: LinkedItem[];
  before: LinkedItem[];
  when: string;
}

/** "6 weeks", or "6 to 8 weeks" when it can run up to a latest end. */
const length = (s: Day, e: Day, latest?: Day) => {
  const a = e - s + 1, b = latest !== undefined ? latest - s + 1 : a;
  const wk = a % 7 === 0 && b % 7 === 0;
  const unit = wk ? 'week' : 'day', x = wk ? a / 7 : a, y = wk ? b / 7 : b;
  return b > a ? `${x} to ${y} ${unit}s` : `${x} ${unit}${x === 1 ? '' : 's'}`;
};

/**
 * The card for a phase or launch picked on the chart. At rest it says where it stands (status, what's in the way),
 * its dates, what it is linked to, and what people logged about it. Everything is changed in place: click the dates
 * to change them (what waits on it is checked, and can move with it, in one change), the link icon to link it,
 * the name to rename it.
 */
export function PhaseCard({ doc, info, theme, grab, onClose, readOnly, onCommit, onLink, onUnlink, picking, onPicking, onSelectItem, onIssueOptions, onQuestions, onPreview, updates, actions }: {
  doc: Doc; info: PhaseInfo; theme: Theme;
  /** Pointer down on the card's head: drag the card. */
  grab: (e: React.PointerEvent) => void;
  onClose: () => void;
  readOnly?: boolean;
  /** Saves a change made in the card. Without it the card only shows. */
  onCommit?: (text: string, message: string) => void;
  onLink?: (from: string, to: string) => void;
  onUnlink?: (from: string, to: string) => void;
  picking: 'after' | 'before' | null;
  onPicking: (dir: 'after' | 'before' | null) => void;
  onSelectItem: (id: string) => void;
  onIssueOptions?: (issue: Issue) => void;
  onQuestions?: (text: string, message: string, id: string) => void;
  /** While dates are being changed: the plan as it would be, so the chart can outline what would move. */
  onPreview?: (text: string | null) => void;
  updates?: ReactNode;
  actions?: ReactNode;
}) {
  const it = info.item;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const ms = isEvent(doc, it);
  const name = itemTitle(doc, it);
  const today = docToday(doc);
  const editable = !readOnly && !!onCommit;
  const canLink = !readOnly && !!onLink;

  const [renaming, setRenaming] = useState(false);
  const [typing, setTyping] = useState(false);
  const typeRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!typing) return;
    const close = (e: MouseEvent) => { if (!typeRef.current?.contains(e.target as Node)) setTyping(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [typing]);
  const [more, setMore] = useState(false);
  const [linking, setLinking] = useState(false);
  const [dir, setDir] = useState<'after' | 'before'>('after');
  /** The date editor: its draft dates, and what that waits on it stays where it is. */
  const [draft, setDraft] = useState<{ start: Day; end: Day } | null>(null);
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());

  // Status: done, blocked, late, or where it is in time.
  const blocked = info.facts.find((f) => f.k === 'Blocked' || f.k === 'Held up by');
  const late = !it.done && it.end < today ? today - it.end : 0;
  const status = it.done ? { text: 'Done', tone: 'ok' }
    : blocked ? { text: 'Blocked', tone: 'risk' }
    : late ? { text: `${late} day${late === 1 ? '' : 's'} late`, tone: 'risk' }
    : it.start <= today ? { text: ms ? 'Today' : 'In progress', tone: 'none' }
    : { text: ms ? 'Upcoming' : 'Not started', tone: 'none' };
  const who = it.by ? `${info.ph.anywhere ? 'Waiting on' : 'Done by'} ${it.by}` : null;
  const snooze = it.snoozed ?? ini?.snoozed;
  // What's in the way, worst first. Being late is said by the status already.
  const notes = info.facts.filter((f) => f.tone && !(late && f.issue?.kind === 'overdue'));
  const long = notes.length > 1 || notes.some((n) => n.v.length > 70);

  // Anything that waits on it and starts before it's finished, as it is now.
  const clashes = useMemo(() => rippleDates(doc, it.id, it.start, it.end).filter((r) => !r.auto), [doc, it]);
  const all = useMemo(() => (draft ? rippleDates(doc, it.id, draft.start, draft.end).filter((r) => !r.auto) : []), [doc, it.id, draft]);
  const moving = useMemo(() => (draft ? rippleDates(doc, it.id, draft.start, draft.end, keep).filter((r) => !r.fixed && !r.auto) : []), [doc, it.id, draft, keep]);
  const changed = !!draft && (draft.start !== it.start || draft.end !== it.end);
  const count = (changed ? 1 : 0) + moving.length;
  const next = useMemo(() => (draft && count ? setDatesOf(doc, [{ id: it.id, ...draft }, ...moving.map((r) => ({ id: r.id, ...r.to }))]) : null), [doc, it.id, draft, moving, count]);
  const preview = useRef(onPreview);
  preview.current = onPreview;
  useEffect(() => { preview.current?.(next); }, [next]);
  useEffect(() => () => preview.current?.(null), []);

  const openDates = () => { setDraft({ start: it.start, end: it.end }); setKeep(new Set()); };
  const closeDates = () => setDraft(null);
  const saveDates = () => {
    if (!next || !onCommit) { closeDates(); return; }
    const n = moving.length;
    const with_ = n ? `, with ${n} thing${n === 1 ? '' : 's'} that wait${n === 1 ? 's' : ''} on it` : '';
    onCommit(next, changed ? `${name} moved${with_}` : `Moved ${n} thing${n === 1 ? '' : 's'} that started before ${name} ends`);
    closeDates();
  };
  const setStart = (d: Day | null) => {
    if (!draft || d === null) return;
    if (ms) setDraft({ start: d, end: d });
    else setDraft({ start: d, end: d > draft.end ? d + (draft.end - draft.start) : draft.end });
  };
  const setEnd = (d: Day | null) => { if (draft && d !== null) setDraft({ ...draft, end: Math.max(draft.start, d) }); };
  const toggleKeep = (id: string) => setKeep((k) => { const s = new Set(k); if (s.has(id)) s.delete(id); else s.add(id); return s; });

  const titleOf = (id: string) => { const x = doc.itemById.get(id); return x ? itemTitle(doc, x) : id; };
  const span = (r: { start: Day; end: Day }, ev: boolean) => (ev ? formatShort(r.start) : `${formatShort(r.start)} – ${formatShort(r.end)}`);

  return (
    <>
      <div className="pc-head card-grip" onPointerDown={grab}>
        <div className="pc-name">
          <span className="pc-sub">
            {ms
              ? <span className="sw-ms" style={{ background: info.c.border, borderColor: info.c.border }} />
              : <span className={`sw-bar ${info.ph.style}`} style={{ background: info.c.fill, borderColor: info.c.border }} />}
            {/* Its name says the initiative unless it has a name of its own: then the initiative goes here. */}
            {it.label && ini && <span className="ellipsis">{ini.title} ·</span>}
            {editable ? (
              <span className="pc-type" ref={typeRef}>
                <button className="pc-type-btn" aria-haspopup="menu" aria-expanded={typing} data-tip="Change the type" onClick={() => setTyping(!typing)}>
                  <span className="ellipsis">{info.ph.name}</span><Icon name="chevron" size={10} style={{ transform: 'rotate(90deg)' }} />
                </button>
                {typing && (
                  <div className="pc-menu pc-type-menu" role="menu" aria-label="Type" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTyping(false); } }}>
                    {doc.phases.map((p) => {
                      const c = themedColors(phaseColors(p.color), theme);
                      const on = p.id === it.phase;
                      return (
                        <button key={p.id} role="menuitemradio" aria-checked={on} autoFocus={on} onClick={() => {
                          setTyping(false);
                          if (!on) onCommit!(setItemPhase(doc, it.id, p.id), `${name} changed to ${p.name}`);
                        }}>
                          {p.style === 'milestone'
                            ? <span className="sw-ms" style={{ background: c.border, borderColor: c.border }} />
                            : <span className={`sw-bar ${p.style}`} style={{ background: c.fill, borderColor: c.border }} />}
                          <span className="grow ellipsis">{p.name}</span>
                          {on && <Icon name="check" size={13} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </span>
            ) : <span className="ellipsis">{info.ph.name}</span>}
          </span>
          {renaming && onCommit ? (
            <input className="pc-title-input" autoFocus defaultValue={it.label ?? ''} placeholder={info.ph.name} aria-label="Name"
              onBlur={(e) => {
                const v = e.target.value.trim();
                setRenaming(false);
                if (v !== (it.label ?? '')) onCommit(setItemLabel(doc, it.id, v || null), v ? `Renamed to ${v}` : `${name} has no name of its own now`);
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }} />
          ) : editable ? (
            <button className="pc-title pc-title-btn" title="Rename" onClick={() => setRenaming(true)}>{name}</button>
          ) : (
            <div className="pc-title">{name}</div>
          )}
        </div>
        <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
      </div>

      <div className="pc-status">
        <span className={`pc-chip ${status.tone}`}>{status.tone !== 'none' && <span className="dot" />}{status.text}</span>
        {who && <span className="muted ellipsis" title={who}>{who}</span>}
        {snooze && <span className="faint ellipsis" title={snooze.reason}>Snoozed until {formatShort(snooze.until)}</span>}
      </div>
      {notes.length > 0 && (
        <div className={`pc-notes${more ? ' open' : ''}`}>
          {notes.map((f) => (
            <div key={`${f.k}:${f.v}`} className={`pc-note ${f.tone}`}>
              <span className="pc-note-text" title={f.v}>{f.k === 'Problem' || f.k === 'Blocked' ? '' : `${f.k}: `}{f.v}</span>
              {f.issue && onIssueOptions && f.issue.kind !== 'diagnostic' && f.issue.kind !== 'stale' && (
                <button className="icon-btn small" aria-label="Find options" data-tip="Find options" onClick={() => onIssueOptions(f.issue!)}><Icon name="sparkle" size={12} /></button>
              )}
            </div>
          ))}
          {long && <button className="link small pc-more" onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button>}
        </div>
      )}

      <section className="pc-sec pc-dates" aria-label="Dates">
        {!draft ? (
          <>
            <div className="pc-dates-row">
              <Icon name="calendar" size={14} />
              {editable && !it.ready
                ? <button className="pc-when-btn" onClick={openDates} title="Change the dates">{info.when}</button>
                : <span className="pc-when-text">{it.ready ? `When ready · ${info.when}` : info.when}</span>}
              {!ms && <span className="faint">{length(it.start, it.end, it.latest)}{it.softEnd ? ', soft end' : ''}</span>}
            </div>
            {clashes.length > 0 && !it.done && (
              <div className="pc-clash">
                <Icon name="alert" size={13} />
                <span className="grow">{clashes.length === 1 ? `${titleOf(clashes[0]!.id)} starts` : `${clashes.length} things start`} before this ends</span>
                {editable && <button className="link small" onClick={openDates}>Fix</button>}
              </div>
            )}
          </>
        ) : (
          <div className="pc-date-edit" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDates(); } }}>
            {ms ? (
              <div className="field"><span className="lab">Date</span><DateField doc={doc} value={draft.start} label="Date" onCommit={setStart} /></div>
            ) : (
              <div className="two">
                <div className="field"><span className="lab">Start</span><DateField doc={doc} value={draft.start} label="Start" onCommit={setStart} /></div>
                <div className="field"><span className="lab">End</span><DateField doc={doc} value={draft.end} label="End" from={draft.start} onCommit={setEnd} /></div>
              </div>
            )}
            {!ms && changed && <span className="small muted">{length(draft.start, draft.end)}, was {length(it.start, it.end, it.latest)}</span>}
            {all.length > 0 && (
              <div className="pc-ripple">
                <div className="pc-ripple-head">
                  <Icon name="alert" size={13} />
                  <span><b>{all.length === 1 ? '1 thing would start' : `${all.length} things would start`} before {changed ? 'this ends' : 'what they wait on ends'}</b>
                    <span className="muted"> Tick what should move along.</span></span>
                </div>
                {all.map((r) => {
                  const x = doc.itemById.get(r.id);
                  const ev = !!x && isEvent(doc, x);
                  const goes = moving.find((m) => m.id === r.id);
                  return (
                    <label key={r.id} className={`pc-ripple-row${r.fixed ? ' fixed' : ''}`}>
                      <input type="checkbox" disabled={r.fixed} checked={!r.fixed && !keep.has(r.id)} onChange={() => toggleKeep(r.id)} />
                      <span className="pc-ripple-text">
                        <span className="pc-ripple-title">{titleOf(r.id)}{r.because !== it.id && <span className="faint"> · after {titleOf(r.because)}</span>}</span>
                        <span className="small muted">
                          {r.fixed ? `${span(r.from, ev)} · agreed date, stays and clashes`
                            : keep.has(r.id) ? `${span(r.from, ev)} · stays, and starts too early`
                            : goes ? <>{span(r.from, ev)} → <b>{span(goes.to, ev)}</b></> : `${span(r.from, ev)} · no need to move now`}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <div className="row gap">
              <button className="small" onClick={closeDates}>Cancel</button>
              <span className="grow" />
              <button className="small primary" disabled={!count} onClick={saveDates}>{count > 1 ? `Move ${count} items` : 'Save'}</button>
            </div>
          </div>
        )}
      </section>

      {(info.after.length > 0 || info.before.length > 0 || canLink) && (
        <section className="pc-sec" aria-label="Links">
          <div className="pc-sec-head">
            <span>Links</span>
            {canLink && (
              <button className={`icon-btn small pc-link-btn${linking ? ' on' : ''}`} aria-label="Link to another phase" data-tip="Link to another phase" aria-expanded={linking}
                onClick={() => { setLinking(!linking); onPicking(null); }}>
                <Icon name="link" size={15} />
              </button>
            )}
          </div>
          {linking && canLink && (
            <div className="pc-linker">
              <div className="segmented pc-dir" role="group" aria-label="Which way">
                <button aria-pressed={dir === 'after'} onClick={() => { setDir('after'); onPicking(null); }}>This needs…</button>
                <button aria-pressed={dir === 'before'} onClick={() => { setDir('before'); onPicking(null); }}>This unblocks…</button>
              </div>
              <DepPicker key={dir} doc={doc} item={it} dir={dir} theme={theme} onClose={() => setLinking(false)}
                onPick={(id) => { if (dir === 'after') onLink!(id, it.id); else onLink!(it.id, id); }} />
              <button className={`link small pc-pick${picking === dir ? ' on' : ''}`} aria-pressed={picking === dir} onClick={() => onPicking(picking === dir ? null : dir)}>
                <Icon name="target" size={13} /> {picking === dir ? 'Picking on the chart…' : 'Pick on the chart'}
              </button>
            </div>
          )}
          {info.after.length === 0 && info.before.length === 0 && !linking && <p className="small faint">Not linked to anything.</p>}
          {([['Needs', info.after, 'after'], ['Unblocks', info.before, 'before']] as const).map(([head, list, side]) => list.map((a, i) => {
            // Needs: `a` comes first. Unblocks: this phase does.
            const [from, to] = side === 'after' ? [a.id, it.id] : [it.id, a.id];
            const tone = depTone({ blocked: false, slack: a.slack, done: a.done });
            return (
              <div key={`${side}:${a.id}`} className={`pc-link-row${a.done ? ' done' : ''}`}>
                <span className="pc-link-side">{i === 0 ? head : ''}</span>
                <button className="pc-dep-open" onClick={() => onSelectItem(a.id)} title={`Open ${a.title}`}>
                  <span className={a.ev ? 'sw-ms' : 'sw-bar'} style={{ background: a.color, borderColor: a.border }} />
                  <span className="pc-dep-title">{a.title}</span>
                </button>
                {/* Tight or too early: how many days, with the date on hover. Otherwise the date. */}
                {!a.done && a.slack < 3
                  ? <span className={`pc-dep-slack ${tone}`} title={`${a.when} · ${a.slack < 0 ? `${-a.slack} days too early` : `${a.slack} days to spare`}`}>{slackText({ slack: a.slack })}</span>
                  : <span className="pc-dep-when">{a.done ? 'Done' : a.when}</span>}
                {onUnlink && !readOnly && (
                  <button className="icon-btn small pc-dep-x" onClick={() => onUnlink(from, to)} data-tip="Unlink"
                    aria-label={side === 'after' ? `${name} no longer needs ${a.title}` : `${a.title} no longer needs ${name}`}>
                    <Icon name="unlink" size={14} />
                  </button>
                )}
              </div>
            );
          }))}
        </section>
      )}

      <Questions key={`questions:${it.id}`} doc={doc} it={it} commit={readOnly ? undefined : onQuestions} />
      {updates}
      {actions}
    </>
  );
}

/**
 * Search for a phase to link to `item`: one it depends on (`after`) or one that needs it (`before`). Each match shows
 * how much room the link would leave ("6d", or "3d late"); one that would make a loop is shown but can't be picked.
 */
function DepPicker({ doc, item, dir, theme, onPick, onClose }: {
  doc: Doc; item: Item; dir: 'after' | 'before'; theme: Theme; onPick: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  /** Whether `from` waits on `target`, directly or further back. */
  const waitsOn = (from: Item, target: string, seen = new Set<string>()): boolean => {
    for (const id of from.after) {
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const x = doc.itemById.get(id);
      if (x && waitsOn(x, target, seen)) return true;
    }
    return false;
  };
  const linked = new Set(dir === 'after' ? item.after : doc.items.filter((x) => x.after.includes(item.id)).map((x) => x.id));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = doc.items
    .filter((x) => x.id !== item.id && !linked.has(x.id))
    .map((x) => {
      const ini = doc.initiatives.find((i) => i.id === x.initiativeId);
      const ph = doc.phaseById.get(x.phase);
      const title = itemTitle(doc, x);
      const hay = `${title} ${ini?.title ?? ''} ${ph?.name ?? ''}`.toLowerCase();
      // Linking it would make a loop: it already waits on this phase (or this one on it), however far back.
      const loop = dir === 'after' ? waitsOn(x, item.id) : waitsOn(item, x.id);
      const slack = dir === 'after' ? item.start - earliestAfter(doc, x, item) : x.start - earliestAfter(doc, item, x);
      const ev = isEvent(doc, x);
      const c = themedColors(phaseColors(ph?.color ?? 'gray'), theme);
      return { x, title, hay, loop, slack, ev, c, sub: `${ini?.title ?? ''}${ph ? ` · ${ph.name}` : ''} · ${ev ? formatShort(x.start) : `ends ${formatShort(x.end)}`}` };
    })
    .filter((m) => words.every((w) => m.hay.includes(w)))
    // Same initiative first, then by date: the likeliest links are near it.
    .sort((a, b) => Number(a.loop) - Number(b.loop) || Number(b.x.initiativeId === item.initiativeId) - Number(a.x.initiativeId === item.initiativeId) || a.x.start - b.x.start)
    .slice(0, 8);
  const pickable = matches.filter((m) => !m.loop);
  // It stays open after a pick, emptied and ready for the next one: add several in a row, Esc when finished.
  const input = useRef<HTMLInputElement>(null);
  const pick = (id: string) => { onPick(id); setQ(''); setAt(0); input.current?.focus(); };
  const cur = Math.min(at, Math.max(0, pickable.length - 1));
  return (
    <div className="dep-picker">
      <input ref={input} autoFocus value={q} placeholder={dir === 'after' ? 'Find what this needs…' : 'Find what this unblocks…'}
        aria-label={dir === 'after' ? 'Find a phase this one needs' : 'Find a phase this one unblocks'}
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(cur + 1, pickable.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
          else if (e.key === 'Enter' && pickable[cur]) pick(pickable[cur]!.x.id);
        }} />
      <div className="dep-picker-list" role="listbox">
        {matches.length === 0 && <div className="dep-picker-empty">No phases match</div>}
        {matches.map((m) => {
          const tone = depTone({ blocked: false, slack: m.slack, done: m.x.done });
          const early = !m.loop && !m.x.done && m.slack < 0;
          return (
            <button key={m.x.id} role="option" aria-selected={!m.loop && pickable[cur] === m} disabled={m.loop}
              className={`dep-picker-opt${!m.loop && pickable[cur] === m ? ' on' : ''}`}
              onMouseEnter={() => { if (!m.loop) setAt(pickable.indexOf(m)); }} onClick={() => pick(m.x.id)}>
              <span className={m.ev ? 'sw-ms' : 'sw-bar'} style={{ background: m.ev ? m.c.border : m.c.fill, borderColor: m.c.border }} />
              <span className="dep-picker-text">
                <span className="dep-picker-title">{m.title}</span>
                <span className={`dep-picker-sub${early ? ' watch-text' : ''}`}>
                  {m.loop ? (dir === 'after' ? 'Would make a loop: it already waits for this' : 'Would make a loop: this already waits for it')
                    : early ? (dir === 'after' ? `Ends after this starts: ${m.sub}` : `Starts before this ends: ${m.sub}`) : m.sub}
                </span>
              </span>
              {!m.loop && !m.x.done && <span className={`pc-dep-slack ${tone}`}>{slackText({ slack: m.slack })}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
