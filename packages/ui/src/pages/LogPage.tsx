import { useMemo, useState } from 'react';
import {
  type Day, type Doc, type Issue, type LogItem, type WeekEntry, addNote, formatIso, groupDateMoves, parse, parseIso, dayLabel, docToday, readNotes, readTeam, removeNote, setDateChangeNote, setNote, weekEntries, weekLabel, weekOf,
} from '@gantt/core';
import type { Platform, Settings } from '../platform';
import { Icon } from '../icons';
import { Linkify } from '../Linkify';
import { Combobox, type ComboOption } from '../Combobox';
import { LogDialog } from '../panels/LogDialog';
import type { NoteKind } from '@gantt/core';
import { Avatar, meIn, nameOf, usePhotos } from './people';
import { WeeklyUpdates, updateWeeks } from './WeeklyUpdates';

export type LogTab = 'updates' | 'log';

const VERBS: Record<string, string> = { delivered: 'delivered', problem: 'has a problem', risk: 'flagged a risk', happened: 'noted', decided: 'recorded a decision' };

const FILTERS: Array<{ id: string; label: string; kinds: string[] | null }> = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'delivered', label: 'Delivered', kinds: ['delivered'] },
  { id: 'problem', label: 'Problems & risks', kinds: ['problem', 'risk', 'unclear'] },
  { id: 'timeline', label: 'Date changes', kinds: ['moved', 'reached'] },
  { id: 'decided', label: 'Decisions', kinds: ['decided'] },
];

const STARTER_TOPICS = ['Incidents', 'Team', 'Operations', 'Other work'];

/** The log dialog away from the Log page (a phase just marked done): it saves the note itself. */
export function QuickLog({ doc, path, settings, initial, commit, onClose }: {
  doc: Doc; path: string; settings: Settings | null;
  initial: { kind?: NoteKind; text?: string; about?: string };
  commit: (text: string, message: string) => void;
  onClose: () => void;
}) {
  const team = useMemo(() => readTeam(doc), [doc]);
  const topics = useMemo(() => [...new Set([...readNotes(doc).map((n) => n.topic).filter((t): t is string => !!t), ...STARTER_TOPICS])], [doc]);
  const sentWeeks = useMemo(() => new Set(updateWeeks(doc, path).filter((w) => w.state === 'sent').map((w) => w.week)), [doc, path]);
  return (
    <LogDialog doc={doc} team={team} me={meIn(team, settings?.yourName)} today={docToday(doc)} topics={topics} sentWeeks={sentWeeks} initial={initial} onClose={onClose}
      onLog={(n) => { commit(addNote(doc, n), `Logged: ${n.text.length > 60 ? `${n.text.slice(0, 59)}…` : n.text}`); onClose(); }} />
  );
}
/** Weeks shown before "Show earlier weeks". */
const FIRST_WEEKS = 4;

/** "2 delivered · 1 problem · 1 date change". */
function tally(entries: WeekEntry[]): string {
  const d = entries.filter((e) => e.kind === 'delivered').length;
  const p = entries.filter((e) => e.kind === 'problem').length;
  const r = entries.filter((e) => e.kind === 'risk').length;
  const m = entries.filter((e) => e.kind === 'moved' || e.kind === 'reached').length;
  const o = entries.length - d - p - r - m;
  return [d && `${d} delivered`, p && `${p} problem${p === 1 ? '' : 's'}`, r && `${r} risk${r === 1 ? '' : 's'}`, m && `${m} date change${m === 1 ? '' : 's'}`, o && `${o} other`].filter(Boolean).join(' · ');
}

/**
 * The log page: the work log and the reports (a weekly update card for each week), as two tabs.
 *
 * The work log: what people delivered, what's in their way, what happened and what was decided, about the
 * roadmap's initiatives or about things that aren't on it, week by week. Date moves and milestones from the chart
 * show here too. Logging opens a dialog, and can be for any day up to today.
 */
export function LogPage({ doc, path, platform, settings, issues, font, logo, tab, onTab, commit, onOpenUpdate, draftsSeen = 0 }: {
  doc: Doc; path: string; platform: Platform; settings: Settings | null;
  issues: Issue[]; font: string; logo: string | null;
  tab: LogTab; onTab: (tab: LogTab) => void;
  commit: (text: string, message: string) => void;
  /** Opens a week's update (this week's when left out). */
  onOpenUpdate: (week?: number) => void;
  /** Changes when an update closes: its draft may be new or changed. */
  draftsSeen?: number;
}) {
  const team = useMemo(() => readTeam(doc), [doc]);
  const photos = usePhotos(platform, path, team.people);
  const me = meIn(team, settings?.yourName);
  const today = docToday(doc);
  const [logging, setLogging] = useState(false);
  const [filter, setFilter] = useState('all');
  const [aboutFilter, setAboutFilter] = useState('');
  const [allWeeks, setAllWeeks] = useState(false);
  const [editing, setEditing] = useState<{ line: number; text: string; need: string; doing: string; rescope?: boolean; on: string } | null>(null);

  const notes = useMemo(() => readNotes(doc), [doc]);
  const topics = useMemo(() => {
    const used = notes.map((n) => n.topic).filter((t): t is string => !!t);
    return [...new Set([...used, ...STARTER_TOPICS])];
  }, [notes]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const weeks = useMemo(() => updateWeeks(doc, path), [doc, path, draftsSeen]);
  const sentWeeks = useMemo(() => new Set(weeks.filter((w) => w.state === 'sent').map((w) => w.week)), [weeks]);
  const thisWeek = weekOf(today);

  const aboutOptions = useMemo<ComboOption[]>(() => [
    ...doc.initiatives.filter((i) => i.line >= 0).map((i) => ({ value: `ini:${i.id}`, label: i.title, hint: doc.visions.find((v) => v.initiatives.includes(i))?.title })),
    ...topics.map((t) => ({ value: `topic:${t}`, label: t, hint: 'Not on the roadmap' })),
  ], [doc, topics]);

  const matches = (e: WeekEntry) => {
    const ks = FILTERS.find((f) => f.id === filter)?.kinds;
    if (ks && !ks.includes(e.kind)) return false;
    if (!aboutFilter) return true;
    return aboutFilter.startsWith('ini:') ? e.initiativeId === aboutFilter.slice(4) : !e.initiativeName && e.topic === aboutFilter.slice(6);
  };
  const shownWeeks = (allWeeks ? weeks : weeks.slice(0, FIRST_WEEKS)).map((w) => {
    const entries = weekEntries(doc, w.week);
    return { ...w, entries, shown: entries.filter(matches) };
  });
  const nothingYet = shownWeeks.every((w) => w.entries.length === 0) && weeks.length <= 1;

  const entry = (g: LogItem) => {
    const e = g.entry;
    const person = team.people.find((p) => p.id === e.by);
    const move = e.move;
    const many = g.moves.length > 1;
    // A why for the moves logged together: each that had the shared one (or none) gets the new one; its own stays.
    const saveWhy = (reason: string, rescope: boolean, on?: Day) => {
      let t = doc.text;
      for (const m of g.moves) {
        if (m.noteLine === undefined) continue;
        const own = !!m.text && m.text !== g.reason;
        t = setDateChangeNote(parse(t), m.noteLine, { reason: own ? m.text : reason, rescope, ...(on !== undefined ? { on } : {}) });
      }
      commit(t, many ? `Said why ${g.moves.length} dates moved` : 'Said why a date moved');
    };
    const removeAll = () => {
      let t = doc.text;
      for (const l of g.moves.map((m) => m.noteLine).filter((l): l is number => l !== undefined).sort((a, b) => b - a)) t = removeNote(parse(t), l);
      commit(t, many ? `Deleted ${g.moves.length} date changes from the log` : 'Deleted a date change from the log');
    };
    const note = e.noteLine !== undefined ? notes.find((n) => n.line === e.noteLine) : undefined;
    // A date change logged in the work log: its why and re-scope can be added or changed any time.
    const change = e.kind === 'moved' && e.noteLine !== undefined ? doc.dateChanges.find((c) => c.line === e.noteLine) : undefined;
    const line = note?.line ?? change?.line;
    const isEditing = line !== undefined && editing?.line === line;
    return (
      <article key={e.key} className="log-entry">
        {move && !person ? <span className="avatar date-log" aria-hidden="true"><Icon name="calendar" size={15} /></span>
          : <Avatar person={person} name={nameOf(team, e.by) ?? '?'} photo={person ? photos[person.id] : undefined} />}
        <div className="log-entry-body">
          <div className="log-entry-head">
            <b>{nameOf(team, e.by) ?? (move ? 'Date log' : 'Someone')}</b>
            <span className={`log-verb ${e.kind}`}>{e.kind === 'moved' ? (many ? (e.by ? `moved ${g.moves.length} dates` : `${g.moves.length} dates moved`) : e.by ? 'moved a date' : 'a date moved') : e.kind === 'reached' ? 'milestone reached' : VERBS[e.kind]}</span>
            {line !== undefined && !isEditing && (
              <span className="log-acts">
                {note && (note.kind === 'problem' || note.kind === 'risk' || note.kind === 'unclear') && (
                  <button className="link small" onClick={() => commit(setNote(doc, note.line, { ...note, resolved: !note.resolved }), note.resolved ? `Reopened a ${note.kind}` : `Marked a ${note.kind} resolved`)}>
                    {note.resolved ? 'Reopen' : 'Mark resolved'}
                  </button>
                )}
                {change && !g.reason && (
                  <button className="link small" onClick={() => setEditing({ line: change.line, text: '', need: '', doing: '', rescope: !!change.rescope, on: formatIso(change.on) })}>Add why</button>
                )}
                <button className="icon-btn small" aria-label="Edit" data-tip="Edit" onClick={() => setEditing(note
                  ? { line: note.line, text: note.text, need: note.need ?? '', doing: note.doing ?? '', on: formatIso(note.on) }
                  : { line: line!, text: g.reason, need: '', doing: '', rescope: !!change?.rescope, on: formatIso(change?.on ?? e.on) })}><Icon name="pencil" size={13} /></button>
                <button className="icon-btn small" aria-label="Delete" data-tip="Delete" onClick={() => (change ? removeAll() : commit(removeNote(doc, line!), 'Deleted a log entry'))}><Icon name="trash" size={13} /></button>
              </span>
            )}
          </div>
          {(g.moves.length ? g.moves : move ? [e] : []).map((m) => m.move && (
            <div key={m.key} className="move-line">
              <b>{m.move.what}</b>
              {m.move.from && <><s>{m.move.from}</s><span aria-hidden="true">→</span></>}
              <b>{m.move.to}</b>
              <span className={`shift ${m.move.tone}`}>{m.move.shift}</span>
              {many && m.text && m.text !== g.reason && <span className="muted">· <Linkify text={m.text} /></span>}
            </div>
          ))}
          {isEditing && change ? (
            <div className="log-edit">
              <input aria-label="Why did it move?" placeholder="Why did it move?" maxLength={280} autoFocus value={editing.text}
                onChange={(ev) => setEditing({ ...editing, text: ev.target.value })}
                onKeyDown={(ev) => { if (ev.key === 'Enter') { saveWhy(editing.text, !!editing.rescope, parseIso(editing.on) ?? undefined); setEditing(null); } if (ev.key === 'Escape') setEditing(null); }} />
              <label className="small muted row gap" title="The work itself changed, so an earlier or shorter phase isn’t shown as progress">
                <input type="checkbox" checked={!!editing.rescope} onChange={(ev) => setEditing({ ...editing, rescope: ev.target.checked })} /> The scope changed (re-scope)
              </label>
              <label className="small muted row gap log-edit-date">Logged on
                <input type="date" aria-label="Logged on" value={editing.on} max={formatIso(today)} onChange={(ev) => setEditing({ ...editing, on: ev.target.value })} />
                {weekOf(parseIso(editing.on) ?? e.on) !== weekOf(e.on) && <span>· goes in the report for {weekLabel(weekOf(parseIso(editing.on) ?? e.on))}</span>}
              </label>
              <div className="row gap">
                <button className="small primary" onClick={() => {
                  saveWhy(editing.text, !!editing.rescope, parseIso(editing.on) ?? undefined);
                  setEditing(null);
                }}>Save</button>
                <button className="small" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          ) : isEditing && note ? (
            <div className="log-edit">
              <textarea aria-label="Text" rows={2} maxLength={280} value={editing.text} onChange={(ev) => setEditing({ ...editing, text: ev.target.value })} />
              {(note.kind === 'problem' || note.kind === 'risk' || note.kind === 'unclear') && <input aria-label="What we're doing about it" placeholder="What are we doing about it?" maxLength={140} value={editing.doing} onChange={(ev) => setEditing({ ...editing, doing: ev.target.value })} />}
              {note.kind === 'problem' && <input aria-label="What would help" placeholder="What would help?" maxLength={140} value={editing.need} onChange={(ev) => setEditing({ ...editing, need: ev.target.value })} />}
              <label className="small muted row gap log-edit-date">Logged on
                <input type="date" aria-label="Logged on" value={editing.on} max={formatIso(today)} onChange={(ev) => setEditing({ ...editing, on: ev.target.value })} />
                {weekOf(parseIso(editing.on) ?? e.on) !== weekOf(e.on) && <span>· goes in the report for {weekLabel(weekOf(parseIso(editing.on) ?? e.on))}</span>}
              </label>
              <div className="row gap">
                <button className="small primary" disabled={!editing.text.trim()} onClick={() => {
                  const on = parseIso(editing.on) ?? note.on;
                  commit(setNote(doc, note.line, { ...note, text: editing.text.trim(), need: editing.need.trim() || undefined, doing: editing.doing.trim() || undefined, on }),
                    on !== note.on ? `Edited a log entry and moved it to ${dayLabel(on)}` : 'Edited a log entry');
                  setEditing(null);
                }}>Save</button>
                <button className="small" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            g.reason && <p className={move ? 'log-why' : 'log-text-shown'}>{move && <span className="faint">Why: </span>}<Linkify text={g.reason} /></p>
          )}
          {e.doing && !isEditing && <p className="log-need"><b className="muted">Doing:</b> <Linkify text={e.doing} /></p>}
          {e.need && !isEditing && <p className="log-need"><b>Would help:</b> <Linkify text={e.need} /></p>}
          <div className="log-meta">
            {e.initiativeName
              ? <><span>{e.kind === 'delivered' ? 'Moves forward' : e.kind === 'problem' || e.kind === 'risk' || e.kind === 'unclear' ? 'Affects' : move ? 'On' : 'About'}</span><span className="about-chip">{e.initiativeName}</span></>
              : <><span>Not on the roadmap</span><span className="about-chip off">{e.topic ?? 'Other'}</span></>}
            {(e.kind === 'problem' || e.kind === 'risk' || e.kind === 'unclear') && <span className={e.resolved ? 'ok-text' : 'risk-text'}>{e.resolved ? 'Resolved' : 'Open'}</span>}
          </div>
        </div>
      </article>
    );
  };

  const updateLink = (week: Day, state: 'sent' | 'none') => (
    <button className={`link small${state === 'sent' ? ' ok-text' : ' strong'}`} onClick={() => onOpenUpdate(week)}>
      {state === 'sent' ? <><Icon name="check" size={12} /> Report posted · open</> : 'Open the report →'}
    </button>
  );

  return (
    <div className="page log-page">
      <div className="log-tabs-row">
        <div className="log-tabs" role="tablist" aria-label="Log and reports">
          <button role="tab" id="tab-log" aria-selected={tab === 'log'} aria-controls="panel-log" tabIndex={tab === 'log' ? 0 : -1}
            onClick={() => onTab('log')} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { onTab('updates'); document.getElementById('tab-updates')?.focus(); } }}>
            Log
          </button>
          <button role="tab" id="tab-updates" aria-selected={tab === 'updates'} aria-controls="panel-updates" tabIndex={tab === 'updates' ? 0 : -1}
            onClick={() => onTab('updates')} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { onTab('log'); document.getElementById('tab-log')?.focus(); } }}>
            Reports
          </button>
        </div>
        {tab === 'log' && <button className="primary log-open" onClick={() => setLogging(true)}>Log</button>}
      </div>
      {tab === 'updates' ? (
        <div className="wu-wrap" role="tabpanel" id="panel-updates" aria-labelledby="tab-updates">
          <WeeklyUpdates doc={doc} path={path} issues={issues} font={font} logo={logo} weeks={weeks} onOpen={onOpenUpdate} />
        </div>
      ) : (
        <div className="log-col" role="tabpanel" id="panel-log" aria-labelledby="tab-log">
          {nothingYet ? (
            <div className="log-empty">
              <b>Nothing logged yet</b>
              <p className="muted">Log what got delivered, what’s in the way and what was decided. It all goes into the weekly update.</p>
              <button className="primary" onClick={() => setLogging(true)}>Log</button>
              <p className="small faint">Or tell Claude in the Ask bar on the chart: “vans slipped to late Feb”. Date moves and milestones you mark done on the chart show up here by themselves.</p>
            </div>
          ) : (
            <>
              <div className="log-head">
                <div className="log-filters" role="group" aria-label="Show">
                  {FILTERS.map((f) => (
                    <button key={f.id} className="pill" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
                  ))}
                </div>
                <Combobox className="log-about-filter" label="Filter by initiative" options={aboutOptions} value={aboutFilter} onChange={setAboutFilter}
                  placeholder="All initiatives" empty="No initiative matches." clearable />
              </div>

              {shownWeeks.map((w) => {
                const days = [...new Set(w.shown.map((e) => e.on))].sort((a, b) => b - a);
                const summary = tally(w.entries);
                return (
                  <section key={w.week} className="log-week" aria-label={`Week of ${weekLabel(w.week)}`}>
                    <header className="log-week-head">
                      <h2>{weekLabel(w.week)}</h2>
                      {w.week < thisWeek ? updateLink(w.week, w.state) : <span className="small faint">Report when the week is over</span>}
                    </header>
                    <div className="log-week-body">
                      {summary && <p className="small muted log-week-sum">{summary}</p>}
                      {days.length === 0 && (
                        <p className="small muted log-week-none">
                          {w.entries.length ? 'Nothing that matches.' : w.week === thisWeek ? 'Nothing logged yet this week.' : 'Nothing logged.'}
                        </p>
                      )}
                      {days.map((d) => (
                        <section key={d} className="log-day">
                          <h3>{d === today ? `Today · ${dayLabel(d)}` : dayLabel(d)}</h3>
                          {groupDateMoves(w.shown.filter((e) => e.on === d)).map(entry)}
                        </section>
                      ))}
                    </div>
                  </section>
                );
              })}
              {!allWeeks && weeks.length > FIRST_WEEKS && (
                <button className="log-more" onClick={() => setAllWeeks(true)}>Show earlier weeks</button>
              )}
              {team.people.length === 0 && <p className="small faint">Add your team in <b>Team</b> to log who did what.</p>}
            </>
          )}
        </div>
      )}
      {logging && (
        <LogDialog doc={doc} team={team} me={me} today={today} topics={topics} sentWeeks={sentWeeks} onClose={() => setLogging(false)}
          onLog={(n) => {
            commit(addNote(doc, n), `Logged: ${n.text.length > 60 ? `${n.text.slice(0, 59)}…` : n.text}`);
            setLogging(false);
            setFilter('all');
            if (weekOf(n.on) < thisWeek - (FIRST_WEEKS - 1) * 7) setAllWeeks(true);
          }} />
      )}
    </div>
  );
}
