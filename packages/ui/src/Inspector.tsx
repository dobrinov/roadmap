import { uiPhaseColors } from './theme';
import { useEffect, useState, type ReactNode } from 'react';
import {
  type Day, type Doc, type Initiative, type Issue, type Item, type LaneMode,
  addDependency, addInitiative, blockedItems, deleteInitiative, deleteItem, deleteVision, movableVisions, moveVisionBy, moveInitiativeBy, setItemLane, dependentsOf, docRange, docToday,
  formatShort, insertItem, isEvent, itemTitle, moveInitiative, openBefore, parse, readDate, removeDependency,
  renameInitiative, renameVision, setAudience, setBlocked, setDescription, setDone, setDoneWithBefore, setFixed, setInitiativeWindow, setItemBy, setItemDates,
  setItemLabel, setLanes, setReady, shiftItem, ymd, linkClash, waitsOn, whatWaitsOn,
} from '@gantt/core';
import { Icon } from './icons';
import { deleteNote } from './PhaseActions';

export interface InspectorActions {
  /** Saves a change. `select` picks what to select once the new text is parsed. */
  commit: (text: string, message: string, select?: (doc: Doc) => string | null) => void;
  select: (id: string | null) => void;
  /** Opens plan health with Claude's options for this problem. */
  onOptions: (issue: Issue) => void;
  onClose: () => void;
}

const fmt = (d: Day, ref: Day) => `${formatShort(d)}${ymd(d).year !== ymd(ref).year ? ` ${ymd(d).year}` : ''}`;
const weeks = (s: Day, e: Day) => { const n = e - s + 1; return n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`; };

/** A date with its year when that isn't this year's ("Mar 1", "Jan 18 2028"), so a field never hides a jump. */
const fmtDay = (doc: Doc, d: Day) => fmt(d, docToday(doc));

/**
 * A date typed the way it's written in the file: "Dec 11", "Dec 11 2027" or "2027-12-11". Without a year it lands
 * where the file would put it (inside the plan's range); an end field passes its start as `from`, so its date
 * lands on or after the start.
 */
function DateField({ doc, value, label, placeholder, from, onCommit }: { doc: Doc; value: Day | null; label: string; placeholder?: string; from?: Day; onCommit: (d: Day | null) => void }) {
  const show = value === null ? '' : fmtDay(doc, value);
  const [draft, setDraft] = useState(show);
  const [bad, setBad] = useState(false);
  useEffect(() => { setDraft(show); setBad(false); }, [show]);
  const done = () => {
    const v = draft.trim();
    if (v === show) return;
    if (!v) { onCommit(null); return; }
    const d = readDate(doc.yearWindow, v, from);
    if (d === null) { setBad(true); return; }
    setBad(false);
    onCommit(d);
  };
  return (
    <input className={`tnum${bad ? ' invalid' : ''}`} value={draft} aria-label={label} placeholder={placeholder} title={bad ? 'Try a date like “Dec 11”' : undefined}
      onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

/** A text field that saves when you leave it or press Enter. */
function TextField({ value, label, placeholder, onCommit, id }: { value: string; label: string; placeholder?: string; onCommit: (v: string) => void; id?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input id={id} value={draft} aria-label={label} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft.trim() !== value) onCommit(draft.trim()); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setDraft(value); e.stopPropagation(); } }} />
  );
}

/** A short description: a few lines of text, saved when you leave the field. */
function DescriptionField({ value, onCommit, id, placeholder }: { value: string; onCommit: (v: string) => void; id: string; placeholder: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea id={id} rows={2} className="about-field" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const t = draft.replace(/\s+/g, ' ').trim(); if (t !== value) onCommit(t); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } if (e.key === 'Escape') { setDraft(value); e.stopPropagation(); } }} />
  );
}

function Toggle({ on, icon, title, hint, risk, onClick }: { on: boolean; icon: string; title: string; hint: string; risk?: boolean; onClick: () => void }) {
  return (
    <button className={`tog${risk ? ' risky' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="tic"><Icon name={icon} size={14} strokeWidth={1.8} /></span>
      <span className="tog-text"><b>{title}</b><small>{hint}</small></span>
    </button>
  );
}

function Swatch({ doc, it }: { doc: Doc; it: Item }) {
  const ph = doc.phaseById.get(it.phase);
  const c = uiPhaseColors(ph?.color ?? 'slate');
  return isEvent(doc, it) ? <span className="sw-ms" style={{ background: c.border, borderColor: c.border }} /> : <span className="sw-bar" style={{ background: c.fill, borderColor: c.border }} />;
}

function Link({ doc, it, when, onClick, extra }: { doc: Doc; it: Item; when: string; onClick: () => void; extra?: ReactNode }) {
  return (
    <div className="dlink-row">
      <button className="dlink" onClick={onClick}><Swatch doc={doc} it={it} /><span className="grow ellipsis">{itemTitle(doc, it)}{it.done ? <span className="faint"> · done</span> : null}</span><span className="faint tnum">{when}</span></button>
      {extra}
    </div>
  );
}

function Problems({ issues, onOptions }: { issues: Issue[]; onOptions: (i: Issue) => void }) {
  return (
    <>
      {issues.map((i) => (
        <div key={i.id} className={`callout ${i.severity === 'error' ? 'risk' : i.severity === 'warning' ? 'watch' : 'note'}`}>
          <b>{i.title}</b><span>{i.detail}</span>
          {i.kind !== 'diagnostic' && i.kind !== 'stale' && <div><button className="small" onClick={() => onOptions(i)}><Icon name="sparkle" size={12} /> Find options</button></div>}
        </div>
      ))}
    </>
  );
}

function BlockForm({ name, onBlock, onCancel }: { name: string; onBlock: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <form className="row gap" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onBlock(reason.trim()); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <input className="grow" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Why is ${name} blocked?`} aria-label={`Why is ${name} blocked?`} />
      <button className="primary small" type="submit" disabled={!reason.trim()}>Block</button>
    </form>
  );
}

function Panel({ title, onClose, children, label }: { title: ReactNode; onClose: () => void; children: ReactNode; label: string }) {
  return (
    <aside className="side" aria-label={label}>
      <div className="side-head"><h2>{title}</h2><button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button></div>
      <div className="side-body">{children}</div>
    </aside>
  );
}

export function Inspector({ doc, issues, selected, ...a }: { doc: Doc; issues: Issue[]; selected: string } & InspectorActions) {
  if (selected.startsWith('@')) {
    const v = doc.visions.find((x) => x.id === selected.slice(1));
    return v ? <VisionPanel doc={doc} visionId={v.id} {...a} /> : null;
  }
  if (selected.startsWith('#')) {
    const ini = doc.initiatives.find((i) => i.id === selected.slice(1));
    return ini ? <InitiativePanel doc={doc} ini={ini} issues={issues} {...a} /> : null;
  }
  const it = doc.itemById.get(selected);
  return it ? <ItemPanel key={it.id} doc={doc} it={it} issues={issues} {...a} /> : null;
}

/** What `it` could wait on: anything it doesn't wait on yet, except what (directly or through others) waits on it. */
function linkable(doc: Doc, it: Item, holds: Item[]): Item[] {
  return doc.items.filter((x) => x.id !== it.id && !it.after.includes(x.id) && !holds.some((h) => h.id === x.id) && !waitsOn(doc, x.id, it.id));
}

/**
 * Makes `it` wait on `on`, the way linking on the chart does: nothing moves. If it now starts too early, the
 * message says so, and plan health shows the clash with ways to fix it.
 */
function dependOn(doc: Doc, it: Item, on: Item): [string, string] {
  const name = itemTitle(doc, it);
  const days = linkClash(doc, it.id, on.id);
  const clash = days ? `. It starts ${days} day${days === 1 ? '' : 's'} before ${itemTitle(doc, on)} ends: see Plan health` : '';
  return [addDependency(doc, it.id, on.id, { push: false }), `${name} now waits on ${itemTitle(doc, on)}${clash}`];
}

function ItemPanel({ doc, it, issues, commit, select, onOptions, onClose }: { doc: Doc; it: Item; issues: Issue[] } & InspectorActions) {
  const [blocking, setBlocking] = useState(false);
  const [confirmDone, setConfirmDone] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ph = doc.phaseById.get(it.phase)!;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId)!;
  const ms = isEvent(doc, it);
  const name = itemTitle(doc, it);
  const ref = docToday(doc);
  const held = blockedItems(doc).get(it.id);
  const mine = issues.filter((i) => i.itemId === it.id || (i.kind === 'blocked' && i.initiativeId === ini.id));
  const before = openBefore(doc, it.id);
  const waits = it.after.map((a) => ({ ref: a, it: doc.itemById.get(a) }));
  const holds = dependentsOf(doc, it.id);
  const candidates = linkable(doc, it, holds);

  // Only this phase moves; anything that now clashes is flagged in plan health.
  const move = (ds: number, de: number, what: string) => commit(setItemDates(doc, it.id, it.start + ds, it.end + de), `${name} ${what}`);
  const setStart = (d: Day | null) => {
    if (d === null || d === it.start) return;
    if (ms) move(d - it.start, d - it.start, `moved to ${fmtDay(doc, d)}`);
    else if (d <= it.end) commit(setItemDates(doc, it.id, d, it.end), `${name} now starts ${fmtDay(doc, d)}`);
    else move(d - it.start, d - it.start, `now starts ${fmtDay(doc, d)}`);
  };
  const setEnd = (d: Day | null) => { if (d !== null && d !== it.end) move(0, Math.max(it.start, d) - it.end, `now ends ${fmtDay(doc, Math.max(it.start, d))}`); };

  return (
    <Panel label="Phase details" onClose={onClose} title={<span className="row gap"><Swatch doc={doc} it={it} />{ph.name}</span>}>
      <div className="field">
        <label htmlFor="f-label">Name</label>
        <TextField id="f-label" value={it.label ?? ''} label="Name" placeholder={ph.name}
          onCommit={(v) => commit(setItemLabel(doc, it.id, v || null), v ? `Renamed to ${v}` : `${ini.title} ${ph.name.toLowerCase()} has no name of its own now`)} />
        <div className="row gap">
          <button className="link small" onClick={() => select(`#${ini.id}`)}>{ini.title} <Icon name="right" size={10} /></button>
          {it.label && <button className="link small" onClick={() => commit(setItemLabel(doc, it.id, null), `${name}: uses its type's name, ${ph.name}`)}>Use the type's name ({ph.name})</button>}
        </div>
        <span className="faint small">Optional. Leave it empty and it shows its type, {ph.name}.</span>
      </div>
      <Problems issues={mine} onOptions={onOptions} />
      {held && !held.direct && <div className="callout risk"><b>Held up by {held.initiative.title}</b><span>It's blocked{held.initiative.blocked!.reason ? `: ${held.initiative.blocked!.reason}` : ''}.</span></div>}
      <div className="field">
        <span className="lab">{ms ? 'Date' : 'Dates'}</span>
        {ms
          ? <DateField doc={doc} value={it.start} label="Date" onCommit={setStart} />
          : <div className="two"><DateField doc={doc} value={it.start} label="Start" onCommit={setStart} /><DateField doc={doc} value={it.end} label="End" from={it.start} onCommit={setEnd} /></div>}
        {!ms && <span className="faint small">{weeks(it.start, it.end)}{it.softEnd ? ' · soft end' : ''}{it.tentative ? ' · tentative' : ''}</span>}
        <div className="row gap">
          <button className="small" onClick={() => move(-7, -7, 'moved a week earlier')}>− 1 week</button>
          <button className="small" onClick={() => move(7, 7, 'moved a week later')}>+ 1 week</button>
          {!ms && <button className="small" onClick={() => move(0, 7, 'is a week longer')}>Longer by a week</button>}
        </div>
      </div>
      <div className="toggles">
        <Toggle on={it.done} icon="check" title="Done" hint={it.done ? 'Finished. Click to reopen.' : before.length ? `${before.length} thing${before.length === 1 ? '' : 's'} before it ${before.length === 1 ? 'is' : 'are'} still open.` : 'Finished work turns grey.'}
          onClick={() => { if (!it.done && before.length) setConfirmDone(!confirmDone); else commit(setDone(doc, it.id, !it.done), `${name} marked ${it.done ? 'open' : 'done'}`); }} />
        {confirmDone && (
          <div className="confirm">
            <p className="small">{before.length === 1 ? 'This comes first and isn’t done yet:' : `These ${before.length} come first and aren’t done yet:`}</p>
            <ul className="small">{before.slice(0, 5).map((b) => <li key={b.id}>{itemTitle(doc, b)}</li>)}{before.length > 5 && <li>and {before.length - 5} more</li>}</ul>
            <div className="row gap"><button className="primary small" onClick={() => { setConfirmDone(false); commit(setDoneWithBefore(doc, it.id), `${name} marked done, with ${before.length} before it`); }}>Mark them all done</button><button className="small" onClick={() => setConfirmDone(false)}>Cancel</button></div>
          </div>
        )}
        <Toggle on={it.fixed} icon="lock" title="Agreed date" hint={it.fixed ? 'Everyone signed off. It never moves on its own.' : 'Off: a goal that moves when work before it slips.'}
          onClick={() => commit(setFixed(doc, it.id, !it.fixed), it.fixed ? `${name} is now a goal that can move` : `${name} is now agreed by everyone`)} />
        {ms && (
          <Toggle on={!!it.ready} icon="calendar" title="When ready"
            hint={it.ready ? 'Moves by itself: the day what it waits on is done. Drag it to give it a date again.'
              : it.after.length ? 'Happens as soon as what it waits on is done, and moves with it.' : 'Link it to the work it waits on first.'}
            onClick={() => { if (it.ready || it.after.length) commit(setReady(doc, it.id, !it.ready), it.ready ? `${name} has a date again` : `${name} happens when ready`); }} />
        )}
        <Toggle on={!!ini.blocked} risk icon="blocked" title={ini.blocked ? 'Blocked' : 'Mark blocked'} hint={ini.blocked ? ini.blocked.reason || 'No reason given. Click to unblock.' : `Flags ${ini.title} and everything waiting on it.`}
          onClick={() => (ini.blocked ? commit(setBlocked(doc, ini.id, null), `${ini.title} is no longer blocked`) : setBlocking(!blocking))} />
        {blocking && <BlockForm name={ini.title} onCancel={() => setBlocking(false)} onBlock={(r) => { setBlocking(false); commit(setBlocked(doc, ini.id, r), `${ini.title} marked blocked: ${r}`); }} />}
      </div>
      {it.lane && (
        <div className="field"><span className="lab">Line</span>
          <div className="row gap"><span className="small">Line {it.lane} of {ini.title}, where you put it</span>
            <button className="link small" onClick={() => commit(setItemLane(doc, it.id, null), `${name} goes on whichever line fits`)}>Make automatic</button></div>
        </div>
      )}
      {ph.anywhere ? (
        <div className="field"><label htmlFor="f-by">Waiting on</label>
          <TextField id="f-by" value={it.by ?? ''} label="Waiting on" placeholder="e.g. Apple, Legal" onCommit={(v) => commit(setItemBy(doc, it.id, v || null), v ? `${name} waits on ${v}` : `${name}: cleared who it waits on`)} />
        </div>
      ) : (
        <div className="field"><label htmlFor="f-by">Done by <span className="faint">· if another team does it</span></label>
          <TextField id="f-by" value={it.by ?? ''} label="Done by" placeholder="e.g. Mobile team" onCommit={(v) => commit(setItemBy(doc, it.id, v || null), v ? `${name} is done by ${v}` : `${name}: cleared who does it`)} />
        </div>
      )}
      <div className="field">
        <span className="lab">Waits on</span>
        <div className="dlist">
          {waits.map((w) => (w.it
            ? <Link key={w.ref} doc={doc} it={w.it} when={formatShort(w.it.end)} onClick={() => select(w.it!.id)}
                extra={<button className="icon-btn small" aria-label={`Stop waiting on ${itemTitle(doc, w.it)}`} data-tip="Remove" onClick={() => commit(removeDependency(doc, it.id, w.ref), `${name} no longer waits on ${itemTitle(doc, w.it!)}`)}><Icon name="close" size={12} /></button>} />
            : <div key={w.ref} className="dlink static"><span className="grow ellipsis">{w.ref.includes(':') ? `${w.ref.split(':')[1]} · ${w.ref.split(':')[0]} team` : w.ref}</span></div>))}
          <select value="" aria-label="Add something it waits on" onChange={(e) => { const on = doc.itemById.get(e.target.value); if (on) commit(...dependOn(doc, it, on)); }}>
            <option value="">+ Waits on…</option>
            {doc.initiatives.filter((i) => i.items.some((x) => candidates.includes(x))).map((i) => (
              <optgroup key={i.id} label={i.title}>{i.items.filter((x) => candidates.includes(x)).map((x) => <option key={x.id} value={x.id}>{x.label ?? doc.phaseById.get(x.phase)?.name} · {formatShort(x.end)}</option>)}</optgroup>
            ))}
          </select>
        </div>
      </div>
      {holds.length > 0 && (
        <div className="field"><span className="lab">Waiting on this</span>
          <div className="dlist">{holds.map((h) => <Link key={h.id} doc={doc} it={h} when={formatShort(h.start)} onClick={() => select(h.id)} />)}</div>
        </div>
      )}
      <div className="row gap side-foot">
        {confirmDelete
          ? <><span className="small">Delete {name}?{deleteNote(whatWaitsOn(doc, it.id))}</span><button className="small danger" onClick={() => commit(deleteItem(doc, it.id), `Deleted ${name}`, () => `#${ini.id}`)}>Delete</button><button className="small" onClick={() => setConfirmDelete(false)}>Cancel</button></>
          : <><button className="link small danger-link" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={13} /> Delete</button><span className="grow" /><span className="faint small">Drag the bar to move it</span></>}
      </div>
    </Panel>
  );
}

/**
 * The phase card's Edit tab: its name, dates, who does it, its line, and what it waits on.
 * Done, agreed, blocked, moving and deleting are on the card's Overview tab.
 */
export function PhaseEdit({ doc, it, commit, select }: { doc: Doc; it: Item; commit: (text: string, message: string) => void; select: (id: string) => void }) {
  const ph = doc.phaseById.get(it.phase)!;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId)!;
  const ms = isEvent(doc, it);
  const name = itemTitle(doc, it);
  const holds = dependentsOf(doc, it.id);
  const candidates = linkable(doc, it, holds);
  const move = (ds: number, de: number, what: string) => commit(setItemDates(doc, it.id, it.start + ds, it.end + de), `${name} ${what}`);
  const setStart = (d: Day | null) => {
    if (d === null || d === it.start) return;
    if (ms) move(d - it.start, d - it.start, `moved to ${fmtDay(doc, d)}`);
    else if (d <= it.end) commit(setItemDates(doc, it.id, d, it.end), `${name} now starts ${fmtDay(doc, d)}`);
    else move(d - it.start, d - it.start, `now starts ${fmtDay(doc, d)}`);
  };
  const setEnd = (d: Day | null) => { if (d !== null && d !== it.end) move(0, Math.max(it.start, d) - it.end, `now ends ${fmtDay(doc, Math.max(it.start, d))}`); };
  return (
    <>
      <div className="field">
        <label htmlFor="pc-label">Name</label>
        <TextField id="pc-label" value={it.label ?? ''} label="Name" placeholder={ph.name}
          onCommit={(v) => commit(setItemLabel(doc, it.id, v || null), v ? `Renamed to ${v}` : `${ini.title} ${ph.name.toLowerCase()} has no name of its own now`)} />
      </div>
      <div className="field">
        <span className="lab">{ms ? 'Date' : 'Dates'}{!ms && <span className="faint"> · {weeks(it.start, it.end)}{it.softEnd ? ', soft end' : ''}{it.tentative ? ', tentative' : ''}</span>}</span>
        {ms
          ? <DateField doc={doc} value={it.start} label="Date" onCommit={setStart} />
          : <div className="two"><DateField doc={doc} value={it.start} label="Start" onCommit={setStart} /><DateField doc={doc} value={it.end} label="End" from={it.start} onCommit={setEnd} /></div>}
        {!ms && <div className="row gap"><button className="small" onClick={() => move(0, -7, 'is a week shorter')} disabled={it.end - 7 < it.start}>A week shorter</button><button className="small" onClick={() => move(0, 7, 'is a week longer')}>A week longer</button></div>}
      </div>
      <div className="field">
        <label htmlFor="pc-by">{ph.anywhere ? 'Waiting on' : <>Done by <span className="faint">· if another team does it</span></>}</label>
        <TextField id="pc-by" value={it.by ?? ''} label={ph.anywhere ? 'Waiting on' : 'Done by'} placeholder={ph.anywhere ? 'e.g. Apple, Legal' : 'e.g. Mobile team'}
          onCommit={(v) => commit(setItemBy(doc, it.id, v || null), v ? `${name} ${ph.anywhere ? 'waits on' : 'is done by'} ${v}` : `${name}: cleared who ${ph.anywhere ? 'it waits on' : 'does it'}`)} />
      </div>
      <div className="field">
        <label htmlFor="pc-after">Depends on</label>
        <select id="pc-after" value="" onChange={(e) => { const on = doc.itemById.get(e.target.value); if (on) commit(...dependOn(doc, it, on)); }}>
          <option value="">+ Add something it waits on…</option>
          {doc.initiatives.filter((i) => i.items.some((x) => candidates.includes(x))).map((i) => (
            <optgroup key={i.id} label={i.title}>{i.items.filter((x) => candidates.includes(x)).map((x) => <option key={x.id} value={x.id}>{x.label ?? doc.phaseById.get(x.phase)?.name} · {formatShort(x.end)}</option>)}</optgroup>
          ))}
        </select>
      </div>
      {it.lane && (
        <div className="field"><span className="lab">Line</span>
          <div className="row gap"><span className="small grow">Line {it.lane}, where you put it</span>
            <button className="link small" onClick={() => commit(setItemLane(doc, it.id, null), `${name} goes on whichever line fits`)}>Make automatic</button></div>
        </div>
      )}
      <div className="row gap">
        <button className="link small" onClick={() => select(`#${ini.id}`)}>{ini.title} settings <Icon name="right" size={10} /></button>
      </div>
    </>
  );
}

function InitiativePanel({ doc, ini, issues, commit, select, onOptions, onClose }: { doc: Doc; ini: Initiative; issues: Issue[] } & InspectorActions) {
  const [blocking, setBlocking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mine = issues.filter((i) => i.initiativeId === ini.id && i.severity !== 'info');
  const today = docToday(doc);
  const committed = doc.visions.filter((v) => !(v.initiatives.length > 0 && v.initiatives.every((i) => i.maybe)));

  const addPhase = (phaseId: string) => {
    const ph = doc.phaseById.get(phaseId)!;
    const last = [...ini.items].sort((a, b) => b.end - a.end)[0];
    const start = last ? last.end + (ph.style === 'milestone' ? 7 : 3) : Math.max(today + 7, docRange(doc).start);
    const r = insertItem(doc, ini.id, { phase: ph.id, start, end: ph.style === 'milestone' ? start : start + 20, after: last && !ph.anywhere ? [last.id] : [] });
    commit(r.text, `Added ${ph.name} to ${ini.title}`, () => r.id);
  };
  const commitTo = () => {
    let text = setInitiativeWindow(doc, ini.id, ini.maybe?.start !== undefined ? { start: ini.maybe.start, end: ini.maybe.end! } : null);
    const target = committed[0];
    if (target && target.id !== ini.visionId) text = moveInitiative(parse(text), ini.id, target.id);
    commit(text, `${ini.title} is on the plan now`, (d) => { const x = d.initiatives.find((i) => i.title === ini.title); return x ? `#${x.id}` : null; });
  };
  const setWindow = (k: 0 | 1, d: Day | null) => {
    const cur = ini.window ? [ini.window.start, ini.window.end] : null;
    if (d === null) { if (cur) commit(setInitiativeWindow(doc, ini.id, null), `${ini.title} has no timeframe now`); return; }
    const next = cur ? [...cur] : [d, d + 90];
    next[k] = d;
    if (next[1]! < next[0]!) next[1] = next[0]! + 30;
    commit(setInitiativeWindow(doc, ini.id, { start: next[0]!, end: next[1]! }), `${ini.title}: planned for ${fmtDay(doc, next[0]!)} – ${fmtDay(doc, next[1]!)}`);
  };
  const lanes = ini.lanes ?? '';
  const sibs = doc.visions.find((v) => v.id === ini.visionId)?.initiatives ?? [];
  // Other initiatives this one's phases wait on, and the ones that wait on it.
  const iniOf = (id: string) => doc.initiatives.find((x) => x.id === (doc.itemById.get(id)?.initiativeId ?? id));
  const needs = [...new Set(ini.items.flatMap((x) => x.after).map(iniOf).filter((x) => x && x.id !== ini.id))] as Initiative[];
  const feeds = doc.initiatives.filter((x) => x.id !== ini.id && x.items.some((y) => y.after.some((a) => iniOf(a)?.id === ini.id)));
  const at = sibs.findIndex((x) => x.id === ini.id);

  return (
    <Panel label="Initiative" onClose={onClose} title="Initiative">
      <div className="field"><label htmlFor="f-ini-title">Name</label>
        <TextField id="f-ini-title" value={ini.title} label="Name" onCommit={(v) => v && commit(renameInitiative(doc, ini.id, v), `Renamed ${ini.title} to ${v}`, (d) => { const x = d.initiatives.find((i) => i.line === ini.line); return x ? `#${x.id}` : null; })} />
      </div>
      <div className="field"><label htmlFor="f-ini-about">Description</label>
        <DescriptionField id="f-ini-about" value={ini.description ?? ''} placeholder="What it is and why it matters, in a sentence or two"
          onCommit={(t) => commit(setDescription(doc, `#${ini.id}`, t), t ? `Described ${ini.title}` : `Removed the description of ${ini.title}`, () => `#${ini.id}`)} />
      </div>
      {ini.line >= 0 && (
        <div className="field"><label htmlFor="f-ini-public">For customers</label>
          {ini.internal ? (
            <p className="small muted">Kept from customers: it never shows in the Customers view or customer presentations.</p>
          ) : (
            <DescriptionField id="f-ini-public" value={ini.public ?? ''} placeholder="What it means for them, in their words. No code names or dates."
              onCommit={(t) => commit(setAudience(doc, ini.id, { public: t }), t ? `Wrote what ${ini.title} means for customers` : `Removed the customer description of ${ini.title}`, () => `#${ini.id}`)} />
          )}
          <label className="check small">
            <input type="checkbox" checked={!!ini.internal}
              onChange={(e) => commit(setAudience(doc, ini.id, { internal: e.target.checked }), e.target.checked ? `${ini.title} is now kept from customers` : `${ini.title} can be shown to customers`, () => `#${ini.id}`)} />
            Internal only
          </label>
        </div>
      )}
      {ini.maybe && (
        <div className="callout note"><b>Undecided</b>
          <span>{ini.maybe.text ? `Maybe ${ini.maybe.text}.` : 'No date yet.'} It stays out of the plan’s checks until you commit to it.</span>
          <div><button className="primary small" onClick={commitTo}>Put it on the plan</button></div>
        </div>
      )}
      <Problems issues={mine} onOptions={onOptions} />
      {!ini.maybe && (
        <>
          <div className="field"><span className="lab">Phases</span>
            <div className="dlist">
              {ini.items.map((x) => <Link key={x.id} doc={doc} it={x} when={isEvent(doc, x) ? formatShort(x.start) : `${formatShort(x.start)} – ${formatShort(x.end)}`} onClick={() => select(x.id)} />)}
              {!ini.items.length && <span className="faint small">No phases yet. Add one below, or double-click in its row on the chart.</span>}
            </div>
            <div className="chips">{doc.phases.map((p) => <button key={p.id} className="chip-btn" onClick={() => addPhase(p.id)}><Icon name="plus" size={11} strokeWidth={2} /> {p.name}</button>)}</div>
          </div>
          {(needs.length > 0 || feeds.length > 0) && (
            <div className="field"><span className="lab">Linked work</span>
              {needs.length > 0 && <div className="small">Waits on {needs.map((x, k) => <span key={x.id}>{k ? ', ' : ''}<button className="link small" onClick={() => select(`#${x.id}`)}>{x.title}</button></span>)}</div>}
              {feeds.length > 0 && <div className="small">Needed by {feeds.map((x, k) => <span key={x.id}>{k ? ', ' : ''}<button className="link small" onClick={() => select(`#${x.id}`)}>{x.title}</button></span>)}</div>}
            </div>
          )}
          <div className="field"><span className="lab">Timeframe <span className="faint">· optional; shown as a track behind the phases</span></span>
            <div className="two">
              <DateField doc={doc} value={ini.window?.start ?? null} label="Timeframe start" placeholder="Start" onCommit={(d) => setWindow(0, d)} />
              <DateField doc={doc} value={ini.window?.end ?? null} label="Timeframe end" placeholder="End" from={ini.window?.start} onCommit={(d) => setWindow(1, d)} />
            </div>
          </div>
          <div className="field"><span className="lab">Lanes</span>
            <div className="segmented">
              {([['', 'Plan default'], ['auto', 'Auto'], ['one', 'One line'], ['split', 'Per phase']] as const).map(([v, l]) => (
                <button key={v} aria-pressed={lanes === v} onClick={() => commit(setLanes(doc, ini.id, (v || null) as LaneMode | null), `${ini.title}: ${l.toLowerCase()} lanes`)}>{l}</button>
              ))}
            </div>
          </div>
          <Toggle on={!!ini.blocked} risk icon="blocked" title={ini.blocked ? 'Blocked' : 'Mark blocked'} hint={ini.blocked ? ini.blocked.reason || 'No reason given. Click to unblock.' : 'Shows it, and everything waiting on it, in red.'}
            onClick={() => (ini.blocked ? commit(setBlocked(doc, ini.id, null), `${ini.title} is no longer blocked`) : setBlocking(!blocking))} />
          {blocking && <BlockForm name={ini.title} onCancel={() => setBlocking(false)} onBlock={(r) => { setBlocking(false); commit(setBlocked(doc, ini.id, r), `${ini.title} marked blocked: ${r}`); }} />}
        </>
      )}
      <div className="field"><label htmlFor="f-goal">Goal</label>
        <select id="f-goal" value={ini.visionId} onChange={(e) => commit(moveInitiative(doc, ini.id, e.target.value), `Moved ${ini.title}`, (d) => { const x = d.initiatives.find((i) => i.title === ini.title && i.visionId === e.target.value); return x ? `#${x.id}` : null; })}>
          {doc.visions.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
        </select>
      </div>
      {sibs.length > 1 && (
        <div className="field"><span className="lab">Order</span>
          <div className="row gap">
            <button className="small" disabled={at === 0} title="Move up (⌥↑)" onClick={() => commit(moveInitiativeBy(doc, ini.id, -1)!, `Moved ${ini.title} up`, () => `#${ini.id}`)}>Move up</button>
            <button className="small" disabled={at === sibs.length - 1} title="Move down (⌥↓)" onClick={() => commit(moveInitiativeBy(doc, ini.id, 1)!, `Moved ${ini.title} down`, () => `#${ini.id}`)}>Move down</button>
          </div>
          <span className="muted small">Or drag its name on the chart, also into another goal.</span>
        </div>
      )}
      <div className="row gap side-foot">
        {confirmDelete
          ? <><span className="small">Delete {ini.title} and its {ini.items.length} phase{ini.items.length === 1 ? '' : 's'}?</span><button className="small danger" onClick={() => commit(deleteInitiative(doc, ini.id), `Deleted ${ini.title}`, () => null)}>Delete</button><button className="small" onClick={() => setConfirmDelete(false)}>Cancel</button></>
          : <button className="link small danger-link" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={13} /> Delete initiative</button>}
      </div>
    </Panel>
  );
}

function VisionPanel({ doc, visionId, commit, onClose }: { doc: Doc; visionId: string } & InspectorActions) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const v = doc.visions.find((x) => x.id === visionId)!;
  const editable = v.line >= 0 && /^\s*#\s/.test(doc.lines[v.line] ?? '');
  const movable = movableVisions(doc);
  const i = movable.findIndex((x) => x.id === v.id);
  const add = () => {
    const r = addInitiative(doc, v.id, 'New initiative');
    commit(r.text, `Added an initiative to ${v.title}`, (d) => { const x = d.initiatives.find((i) => i.line === r.line); return x ? `#${x.id}` : null; });
  };
  return (
    <Panel label="Goal" onClose={onClose} title="Goal">
      <div className="field"><label htmlFor="f-v-title">Name</label>
        {editable
          ? <TextField id="f-v-title" value={v.title} label="Name" onCommit={(t) => t && commit(renameVision(doc, v.id, t), `Renamed the goal to ${t}`, (d) => { const x = d.visions.find((y) => y.line === v.line); return x ? `@${x.id}` : null; })} />
          : <span>{v.title}</span>}
      </div>
      {editable
        ? <div className="field"><label htmlFor="f-v-about">Description</label>
            <DescriptionField id="f-v-about" value={v.description ?? ''} placeholder="The outcome you’re after, in a sentence or two"
              onCommit={(t) => commit(setDescription(doc, `@${v.id}`, t), t ? `Described ${v.title}` : `Removed the description of ${v.title}`, () => `@${v.id}`)} />
          </div>
        : v.description && <p className="small">{v.description}</p>}
      <p className="muted small">A goal is the outcome you’re after. The initiatives under it are the ways you’ll get there.</p>
      <div><button className="small" onClick={add}><Icon name="plus" size={12} /> Add initiative</button></div>
      {editable && movable.length > 1 && i >= 0 && (
        <div className="field"><label>Order</label>
          <div className="row gap">
            <button className="small" disabled={i === 0} title="Move up (⌥↑)" onClick={() => commit(moveVisionBy(doc, v.id, -1)!, `Moved ${v.title} up`, () => `@${v.id}`)}>Move up</button>
            <button className="small" disabled={i === movable.length - 1} title="Move down (⌥↓)" onClick={() => commit(moveVisionBy(doc, v.id, 1)!, `Moved ${v.title} down`, () => `@${v.id}`)}>Move down</button>
          </div>
          <span className="muted small">Or drag the goal’s name. Undecided always stays at the bottom.</span>
        </div>
      )}
      {editable && (
        <div className="row gap side-foot">
          {confirmDelete
            ? <><span className="small">Delete {v.title} and everything under it?</span><button className="small danger" onClick={() => commit(deleteVision(doc, v.id), `Deleted ${v.title}`, () => null)}>Delete</button><button className="small" onClick={() => setConfirmDelete(false)}>Cancel</button></>
            : <button className="link small danger-link" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={13} /> Delete goal</button>}
        </div>
      )}
    </Panel>
  );
}
