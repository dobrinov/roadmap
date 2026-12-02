import { useMemo, useState } from 'react';
import {
  type Doc, type Issue, type NoteKind, type WeekEntry, addNote, dayLabel, docToday, readNotes, readTeam, removeNote, setNote, weekEntries, weekLabel, weekOf,
} from '@gantt/core';
import type { Platform, Settings } from '../platform';
import { Icon } from '../icons';
import { Avatar, meIn, nameOf, usePhotos } from './people';
import { WeeklyUpdates, updateWeeks } from './WeeklyUpdates';

export type LogTab = 'updates' | 'log';

/** What someone logs, put the way they'd say it. */
const KINDS: Array<{ kind: NoteKind; chip: string; verb: string; placeholder: string; connector: string }> = [
  { kind: 'delivered', chip: 'I delivered something', verb: 'delivered', placeholder: 'What did you get done? e.g. chargers are in at the Leeds depot', connector: 'It moves forward' },
  { kind: 'problem', chip: 'I have a problem', verb: 'has a problem', placeholder: 'What’s in the way? e.g. the van maker pushed delivery to late February', connector: 'It affects' },
  { kind: 'happened', chip: 'Something happened', verb: 'noted', placeholder: 'What happened that people should know? e.g. a new partner signed', connector: 'It’s about' },
  { kind: 'decided', chip: 'We decided', verb: 'recorded a decision', placeholder: 'What was decided, and why? e.g. pause the store-picker redesign until Q2', connector: 'It’s about' },
];
const kindOf = (k: string) => KINDS.find((x) => x.kind === k);

const FILTERS: Array<{ id: string; label: string; kinds: string[] | null }> = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'delivered', label: 'Delivered', kinds: ['delivered'] },
  { id: 'problem', label: 'Problems', kinds: ['problem'] },
  { id: 'timeline', label: 'Dates & milestones', kinds: ['moved', 'reached'] },
  { id: 'happened', label: 'Happened', kinds: ['happened'] },
  { id: 'decided', label: 'Decisions', kinds: ['decided'] },
];

const STARTER_TOPICS = ['Incidents', 'Team', 'Operations', 'Other work'];

/**
 * The log page: the weekly updates (a card for each week) and the work log, as two tabs.
 *
 * The work log: what people delivered, what's in their way, what happened and what was decided, about the
 * roadmap's initiatives or about things that aren't on it. Date moves and milestones from the chart show here too.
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
  const [kind, setKind] = useState<NoteKind>('delivered');
  const [text, setText] = useState('');
  const [need, setNeed] = useState('');
  const initiatives = doc.initiatives.filter((i) => i.line >= 0);
  const [about, setAbout] = useState(() => (initiatives[0] ? `ini:${initiatives[0].id}` : 'topic:Other work'));
  const [newTopic, setNewTopic] = useState('');
  const [by, setBy] = useState<string>('');
  const [week, setWeek] = useState(() => weekOf(today));
  const [filter, setFilter] = useState('all');
  const [aboutFilter, setAboutFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ line: number; text: string; need: string } | null>(null);

  const notes = useMemo(() => readNotes(doc), [doc]);
  const topics = useMemo(() => {
    const used = notes.map((n) => n.topic).filter((t): t is string => !!t);
    return [...new Set([...used, ...STARTER_TOPICS])];
  }, [notes]);
  const entries = useMemo(() => weekEntries(doc, week), [doc, week]);
  const k = kindOf(kind)!;
  const who = by || me?.id || '';

  const log = () => {
    const t = text.trim();
    if (!t) return;
    const topic = about === 'topic:+' ? newTopic.trim() : about.startsWith('topic:') ? about.slice(6) : undefined;
    const iniId = about.startsWith('ini:') ? about.slice(4) : undefined;
    const ini = iniId ? doc.initiatives.find((i) => i.id === iniId) : undefined;
    const goal = about.startsWith('goal:') ? doc.visions.find((v) => v.id === about.slice(5)) : undefined;
    commit(addNote(doc, {
      kind, on: today, text: t, ...(who ? { by: who } : {}),
      ...(ini ? { about: ini.id, aboutName: ini.title } : goal ? { goal: goal.id, aboutName: goal.title } : { topic: topic || 'Other work' }),
      ...(kind === 'problem' && need.trim() ? { need: need.trim() } : {}),
    }), `Logged: ${t.length > 60 ? `${t.slice(0, 59)}…` : t}`);
    setText(''); setNeed(''); setNewTopic('');
    if (about === 'topic:+') setAbout(`topic:${topic || 'Other work'}`);
    setWeek(weekOf(today)); setFilter('all'); setAboutFilter(null);
  };

  const matches = (e: WeekEntry) => {
    const ks = FILTERS.find((f) => f.id === filter)?.kinds;
    if (ks && !ks.includes(e.kind)) return false;
    if (!aboutFilter) return true;
    return aboutFilter.startsWith('ini:') ? e.initiativeId === aboutFilter.slice(4) : e.topic === aboutFilter.slice(6);
  };
  const shown = entries.filter(matches);
  const days = [...new Set(shown.map((e) => e.on))].sort((a, b) => b - a);
  const count = (ks: string[] | null) => entries.filter((e) => !ks || ks.includes(e.kind)).length;

  const tally = (pred: (e: WeekEntry) => boolean) => {
    const mine = entries.filter(pred);
    const d = mine.filter((e) => e.kind === 'delivered').length;
    const p = mine.filter((e) => e.kind === 'problem').length;
    const m = mine.filter((e) => e.kind === 'moved' || e.kind === 'reached').length;
    const o = mine.length - d - p - m;
    return [d && `${d} delivered`, p && `${p} problem${p === 1 ? '' : 's'}`, m && `${m} date change${m === 1 ? '' : 's'}`, o && `${o} other`].filter(Boolean).join(' · ') || 'Nothing this week';
  };
  const openProblems = notes.filter((n) => n.kind === 'problem' && !n.resolved).length;
  const isThisWeek = week === weekOf(today);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const weeks = useMemo(() => updateWeeks(doc, path), [doc, path, draftsSeen]);
  const loggedNow = useMemo(() => weekEntries(doc, weekOf(today)).length, [doc, today]);
  const withUpdate = weeks.filter((w) => w.state !== 'none').length;

  return (
    <div className="page log-page">
      <div className="log-tabs" role="tablist" aria-label="Weekly updates and log">
        <button role="tab" id="tab-updates" aria-selected={tab === 'updates'} aria-controls="panel-updates" tabIndex={tab === 'updates' ? 0 : -1}
          onClick={() => onTab('updates')} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { onTab('log'); document.getElementById('tab-log')?.focus(); } }}>
          Weekly updates <span className="tab-n">· {withUpdate}</span>
        </button>
        <button role="tab" id="tab-log" aria-selected={tab === 'log'} aria-controls="panel-log" tabIndex={tab === 'log' ? 0 : -1}
          onClick={() => onTab('log')} onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { onTab('updates'); document.getElementById('tab-updates')?.focus(); } }}>
          Log <span className="tab-n">· {loggedNow} this week</span>
        </button>
      </div>
      {tab === 'updates' ? (
        <div className="wu-wrap" role="tabpanel" id="panel-updates" aria-labelledby="tab-updates">
          <WeeklyUpdates doc={doc} path={path} issues={issues} font={font} logo={logo} weeks={weeks} onOpen={onOpenUpdate} />
        </div>
      ) : (
      <div className="page-cols" role="tabpanel" id="panel-log" aria-labelledby="tab-log">
        <div className="page-main">
          <section className="log-compose" aria-label="Log something">
            <div className="log-kinds" role="group" aria-label="What are you logging?">
              {KINDS.map((x) => (
                <button key={x.kind} className={`log-kind ${x.kind}`} aria-pressed={kind === x.kind} onClick={() => setKind(x.kind)}>{x.chip}</button>
              ))}
            </div>
            <label className="sr-only" htmlFor="log-text">{k.chip}</label>
            <textarea id="log-text" className="log-text" rows={2} value={text} placeholder={k.placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) log(); }} />
            {kind === 'problem' && (
              <div className="log-row">
                <label htmlFor="log-need">What would help?</label>
                <input id="log-need" className="grow" value={need} onChange={(e) => setNeed(e.target.value)} placeholder="Optional: e.g. approval to lease two vans (finance)" />
              </div>
            )}
            <div className="log-row">
              <label htmlFor="log-about">{k.connector}</label>
              <select id="log-about" value={about} onChange={(e) => setAbout(e.target.value)}>
                {doc.visions.filter((v) => v.line >= 0 && v.initiatives.some((i) => i.line >= 0)).map((v) => (
                  <optgroup key={v.id} label={v.title}>
                    <option value={`goal:${v.id}`}>{v.title}: the whole goal</option>
                    {v.initiatives.filter((i) => i.line >= 0).map((i) => <option key={i.id} value={`ini:${i.id}`}>{i.title}</option>)}
                  </optgroup>
                ))}
                <optgroup label="Not on the roadmap">
                  {topics.map((t) => <option key={t} value={`topic:${t}`}>{t}</option>)}
                  <option value="topic:+">New topic…</option>
                </optgroup>
              </select>
              {about === 'topic:+' && <input aria-label="New topic" value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="e.g. Hiring" />}
              {team.people.length > 0 && (
                <>
                  <label htmlFor="log-by">Logged by</label>
                  <select id="log-by" value={who} onChange={(e) => setBy(e.target.value)}>
                    {!who && <option value="">Choose…</option>}
                    {team.people.map((p) => <option key={p.id} value={p.id}>{p.id === me?.id ? `${p.name} (you)` : p.name}</option>)}
                  </select>
                </>
              )}
              <span className="grow" />
              <button className="primary" disabled={!text.trim()} onClick={log}>Log it</button>
            </div>
            <p className="small faint">
              Or tell Claude in the Ask bar on the chart: “vans slipped to late Feb, we need lease approval”. Date moves and milestones you mark done on the chart appear here on their own.
            </p>
          </section>

          <div className="log-head">
            <div className="week-nav">
              <button className="icon-btn" aria-label="Previous week" onClick={() => setWeek(week - 7)}><Icon name="left" size={14} /></button>
              <h2>{isThisWeek ? 'This week' : 'Week of'} · {weekLabel(week)}</h2>
              <button className="icon-btn" aria-label="Next week" disabled={isThisWeek} onClick={() => setWeek(week + 7)}><Icon name="right" size={14} /></button>
            </div>
            <div className="log-filters" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button key={f.id} className="pill" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label} <span className="pill-n">{count(f.kinds)}</span>
                </button>
              ))}
              {aboutFilter && (
                <button className="pill" aria-pressed onClick={() => setAboutFilter(null)}>
                  {aboutFilter.startsWith('ini:') ? doc.initiatives.find((i) => i.id === aboutFilter.slice(4))?.title : aboutFilter.slice(6)} <Icon name="close" size={10} />
                </button>
              )}
            </div>
          </div>

          {days.length === 0 && <p className="log-empty">{entries.length ? 'Nothing logged that matches.' : 'Nothing logged this week yet.'}</p>}
          {days.map((d) => (
            <section key={d} className="log-day">
              <h3>{d === today ? `Today · ${dayLabel(d)}` : dayLabel(d)}</h3>
              {shown.filter((e) => e.on === d).map((e) => {
                const person = team.people.find((p) => p.id === e.by);
                const move = e.move;
                const note = e.noteLine !== undefined ? notes.find((n) => n.line === e.noteLine) : undefined;
                const isEditing = note && editing?.line === note.line;
                return (
                  <article key={e.key} className="log-entry">
                    {move ? <span className="avatar date-log" aria-hidden="true"><Icon name="calendar" size={15} /></span>
                      : <Avatar person={person} name={nameOf(team, e.by) ?? '?'} photo={person ? photos[person.id] : undefined} />}
                    <div className="log-entry-body">
                      <div className="log-entry-head">
                        <b>{move ? 'Date log' : nameOf(team, e.by) ?? 'Someone'}</b>
                        <span className={`log-verb ${e.kind}`}>{e.kind === 'moved' ? 'a date moved' : e.kind === 'reached' ? 'milestone reached' : kindOf(e.kind)?.verb}</span>
                        {note && !isEditing && (
                          <span className="log-acts">
                            {note.kind === 'problem' && (
                              <button className="link small" onClick={() => commit(setNote(doc, note.line, { ...note, resolved: !note.resolved }), note.resolved ? 'Reopened a problem' : 'Marked a problem resolved')}>
                                {note.resolved ? 'Reopen' : 'Mark resolved'}
                              </button>
                            )}
                            <button className="icon-btn small" aria-label="Edit" data-tip="Edit" onClick={() => setEditing({ line: note.line, text: note.text, need: note.need ?? '' })}><Icon name="pencil" size={13} /></button>
                            <button className="icon-btn small" aria-label="Delete" data-tip="Delete" onClick={() => commit(removeNote(doc, note.line), 'Deleted a log entry')}><Icon name="trash" size={13} /></button>
                          </span>
                        )}
                      </div>
                      {move && (
                        <div className="move-line">
                          <b>{move.what}</b>
                          {move.from && <><s>{move.from}</s><span aria-hidden="true">→</span></>}
                          <b>{move.to}</b>
                          <span className={`shift ${move.tone}`}>{move.shift}</span>
                        </div>
                      )}
                      {isEditing ? (
                        <div className="log-edit">
                          <textarea aria-label="Text" rows={2} value={editing.text} onChange={(ev) => setEditing({ ...editing, text: ev.target.value })} />
                          {note.kind === 'problem' && <input aria-label="What would help" placeholder="What would help?" value={editing.need} onChange={(ev) => setEditing({ ...editing, need: ev.target.value })} />}
                          <div className="row gap">
                            <button className="small primary" disabled={!editing.text.trim()} onClick={() => {
                              commit(setNote(doc, note.line, { ...note, text: editing.text.trim(), need: editing.need.trim() || undefined }), 'Edited a log entry');
                              setEditing(null);
                            }}>Save</button>
                            <button className="small" onClick={() => setEditing(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        e.text && <p className={move ? 'log-why' : 'log-text-shown'}>{move && <span className="faint">Why: </span>}{e.text}</p>
                      )}
                      {e.need && !isEditing && <p className="log-need"><b>Would help:</b> {e.need}</p>}
                      <div className="log-meta">
                        {e.initiativeName
                          ? <><span>{e.kind === 'delivered' ? 'Moves forward' : e.kind === 'problem' ? 'Affects' : move ? 'On' : 'About'}</span><span className="about-chip">{e.initiativeName}</span></>
                          : <><span>Not on the roadmap</span><span className="about-chip off">{e.topic ?? 'Other'}</span></>}
                        {e.kind === 'problem' && <span className={e.resolved ? 'ok-text' : 'risk-text'}>{e.resolved ? 'Resolved' : 'Open'}</span>}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
        </div>

        <aside className="page-rail">
          <section className="rail-card">
            <h2>{isThisWeek ? 'This week so far' : weekLabel(week)}</h2>
            <p className="muted">
              {count(['delivered'])} delivered, {count(['problem'])} problem{count(['problem']) === 1 ? '' : 's'} logged
              {openProblems ? ` (${openProblems} open in all)` : ''}, {count(['moved', 'reached'])} date change{count(['moved', 'reached']) === 1 ? '' : 's'} and milestone{count(['moved', 'reached']) === 1 ? '' : 's'}.
            </p>
            <button className="link strong" onClick={() => onOpenUpdate(isThisWeek ? undefined : week)}>{isThisWeek ? 'Write this week’s update →' : 'Open this week’s update →'}</button>
          </section>
          <section className="rail-list">
            <h3>Initiatives</h3>
            {initiatives.map((i) => {
              const lead = team.people.find((p) => p.id === i.lead);
              const on = aboutFilter === `ini:${i.id}`;
              return (
                <button key={i.id} className="rail-row" aria-pressed={on} onClick={() => setAboutFilter(on ? null : `ini:${i.id}`)}>
                  {lead ? <Avatar person={lead} photo={photos[lead.id]} size={24} /> : <span className="avatar empty" style={{ width: 24, height: 24 }} />}
                  <span className="rail-text"><span>{i.title}</span><span className="small muted">{tally((e) => e.initiativeId === i.id)}</span></span>
                </button>
              );
            })}
          </section>
          <section className="rail-list">
            <h3>Not on the roadmap</h3>
            {topics.map((t) => {
              const on = aboutFilter === `topic:${t}`;
              return (
                <button key={t} className="rail-row" aria-pressed={on} onClick={() => setAboutFilter(on ? null : `topic:${t}`)}>
                  <span className="rail-text"><span>{t}</span><span className="small muted">{tally((e) => e.topic === t)}</span></span>
                </button>
              );
            })}
            <p className="small faint">Topics appear as people log. One that keeps coming up can become an initiative on the chart.</p>
          </section>
          {team.people.length === 0 && (
            <p className="small faint">Add your team in <b>Team</b> to log who did what.</p>
          )}
        </aside>
      </div>
      )}
    </div>
  );
}
