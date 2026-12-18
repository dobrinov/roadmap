import { useEffect, useMemo, useState } from 'react';
import { type Day, type Doc, type Note, type NoteKind, type Team, formatIso, isConcern, parseIso, weekLabel, weekOf } from '@gantt/core';
import { Combobox, type ComboOption } from '../Combobox';
import { Icon } from '../icons';
import { pasteLink } from '../Linkify';

/** What someone logs. "Note" is stored as `happened`. */
export const LOG_KINDS: Array<{ kind: NoteKind; label: string; question: string; placeholder: string }> = [
  { kind: 'delivered', label: 'Delivered', question: 'What did you get done?', placeholder: 'e.g. Customers can now pay by bank transfer at checkout, so the January launch can go ahead.' },
  { kind: 'problem', label: 'Problem', question: 'What’s in the way?', placeholder: 'e.g. The supplier pushed delivery to late February, so the pilot can’t start on time.' },
  { kind: 'risk', label: 'Risk', question: 'What might go wrong?', placeholder: 'e.g. Certification takes ten days and would run into the December freeze, so the January beta may slip.' },
  { kind: 'waiting', label: 'Waiting', question: 'Who are we waiting on, and for what?', placeholder: 'e.g. Apple hasn’t approved in-app provisioning yet; the beta can’t start without it.' },
  { kind: 'unclear', label: 'Unclear', question: 'What isn’t settled yet?', placeholder: 'e.g. We haven’t agreed how to bill for cards; Zlatan is trying one option and we meet again on Thursday.' },
  { kind: 'decided', label: 'Decision', question: 'What was decided, and why?', placeholder: 'e.g. We’ll pause the store-picker redesign until Q2 so the team can finish checkout first.' },
  { kind: 'happened', label: 'Note', question: 'What should people know?', placeholder: 'e.g. A new partner signed, which lets us launch in two more countries.' },
];

export const MAX_TEXT = 280;
const MAX_NEED = 140;

/**
 * Log something: what kind, what happened, which initiative (or not on the roadmap), when, and who. Every field is
 * needed (any length of text), and the text is written for people outside the team, who read it in the weekly update.
 */
export function LogDialog({ doc, team, me, today, topics, sentWeeks, initial, onLog, onClose }: {
  doc: Doc; team: Team;
  /** The person using the app, when they're in the team: suggested first, never chosen for them. */
  me?: { id: string };
  today: Day;
  /** Topics for work that isn't on the roadmap. */
  topics: string[];
  /** Weeks (their Mondays) whose report is posted. */
  sentWeeks: Set<Day>;
  /** Filled in to start with (a phase just marked done): what kind, what to say, and the initiative (`ini:<id>`). */
  initial?: { kind?: NoteKind; text?: string; about?: string };
  onLog: (note: Omit<Note, 'line'>) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<NoteKind>(initial?.kind ?? 'delivered');
  const [text, setTextRaw] = useState(initial?.text ?? '');
  /** The text was typed (or came with the dialog), so choosing a delivered initiative no longer fills it in. */
  const [typed, setTyped] = useState(!!initial?.text);
  const setText = (t: string | ((was: string) => string)) => { setTyped(true); setTextRaw(t); };
  const [need, setNeed] = useState('');
  const [doing, setDoing] = useState('');
  const concern = isConcern(kind);
  const [about, setAbout] = useState(initial?.about ?? '');
  const [offRoadmap, setOffRoadmap] = useState(false);
  const [topic, setTopic] = useState(topics.includes('Other work') ? 'Other work' : topics[0] ?? 'Other work');
  const [when, setWhen] = useState<'today' | 'yesterday' | 'earlier'>('today');
  const [earlier, setEarlier] = useState(today - 7);
  const [by, setBy] = useState('');
  const k = LOG_KINDS.find((x) => x.kind === kind)!;

  const aboutOptions = useMemo<ComboOption[]>(() => doc.visions.filter((v) => v.line >= 0).flatMap((v) => {
    const inis = v.initiatives.filter((i) => i.line >= 0);
    if (!inis.length) return [];
    return [
      ...inis.map((i) => ({ value: `ini:${i.id}`, label: i.title, hint: v.title })),
      { value: `goal:${v.id}`, label: `${v.title}: the whole goal`, hint: 'Goal' },
    ];
  }), [doc]);
  const people = useMemo<ComboOption[]>(() => {
    const all = team.people.map((p) => ({ value: p.id, label: p.name, ...(p.title ? { hint: p.title } : {}) }));
    const mine = all.findIndex((p) => p.value === me?.id);
    if (mine > 0) all.unshift(...all.splice(mine, 1));
    return all.map((p) => (p.value === me?.id ? { ...p, label: `${p.label} (you)` } : p));
  }, [team, me]);
  const topicOptions = useMemo<ComboOption[]>(() => topics.map((t) => ({ value: t, label: t })), [topics]);

  const on = when === 'today' ? today : when === 'yesterday' ? today - 1 : Math.min(earlier, today);
  const week = weekOf(on);
  const len = text.trim().length;
  /** "X delivered" for the chosen initiative or goal, while nothing is typed. */
  const aboutName = offRoadmap ? '' : aboutOptions.find((o) => o.value === about)?.label.replace(/: the whole goal$/, '') ?? '';
  const suggested = kind === 'delivered' && aboutName ? `${aboutName} delivered` : '';
  useEffect(() => { if (!typed) setTextRaw(suggested); }, [suggested, typed]);
  const missing = [
    len === 0 ? 'a description' : '',
    offRoadmap ? (topic ? '' : 'a topic') : about ? '' : 'an initiative',
    people.length && !by ? 'who logged it' : '',
  ].filter(Boolean);

  const submit = () => {
    if (missing.length) return;
    const iniId = !offRoadmap && about.startsWith('ini:') ? about.slice(4) : undefined;
    const ini = iniId ? doc.initiatives.find((i) => i.id === iniId) : undefined;
    const goal = !offRoadmap && about.startsWith('goal:') ? doc.visions.find((v) => v.id === about.slice(5)) : undefined;
    onLog({
      kind, on, text: text.trim(), ...(by ? { by } : {}),
      ...(ini ? { about: ini.id, aboutName: ini.title } : goal ? { goal: goal.id, aboutName: goal.title } : { topic }),
      ...(concern && need.trim() ? { need: need.trim() } : {}),
      ...(concern && doing.trim() ? { doing: doing.trim() } : {}),
    });
  };

  return (
    <div className="modal-backdrop log-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
      }}>
      <div className="modal log-dialog" role="dialog" aria-modal="true" aria-labelledby="log-dialog-title">
        <div className="modal-head">
          <div className="log-dialog-title">
            <h2 id="log-dialog-title">Log something</h2>
            <p className="small muted">People outside the team read these in the weekly update. Write so they can follow.</p>
          </div>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>

        <div className="log-types" role="radiogroup" aria-label="What is it?">
          {LOG_KINDS.map((x) => (
            <button key={x.kind} role="radio" aria-checked={kind === x.kind} className={`log-type ${x.kind}`} onClick={() => setKind(x.kind)}>
              <span className={`log-dot ${x.kind}`} aria-hidden="true" />{x.label}
            </button>
          ))}
        </div>

        <div className="log-field">
          <label htmlFor="log-text">{k.question}</label>
          <textarea id="log-text" className="log-text" rows={3} maxLength={MAX_TEXT} autoFocus value={text} placeholder={k.placeholder} onChange={(e) => setText(e.target.value)} onPaste={(e) => pasteLink(e, setText)} />
          <div className="log-help">
            <span>Say what changed and why it matters. Spell out acronyms and code names.</span>
            <span className={len >= MAX_TEXT - 20 ? 'watch-text' : ''}>{`${len} / ${MAX_TEXT}`}</span>
          </div>
        </div>

        {concern && (
          <div className="log-field">
            <label htmlFor="log-doing">What are we doing about it? <span className="faint">(optional)</span></label>
            <input id="log-doing" maxLength={MAX_NEED} value={doing} onChange={(e) => setDoing(e.target.value)} onPaste={(e) => pasteLink(e, setDoing)} placeholder="e.g. Asked the supplier for a date; back to finance on Thursday" />
          </div>
        )}
        {concern && (
          <div className="log-field">
            <label htmlFor="log-need">Do you need help from leaders? <span className="faint">(optional: leave it empty if this is just so they know)</span></label>
            <input id="log-need" maxLength={MAX_NEED} value={need} onChange={(e) => setNeed(e.target.value)} onPaste={(e) => pasteLink(e, setNeed)} placeholder="e.g. Approval from finance to lease two vans" />
          </div>
        )}

        <div className="log-field">
          <div className="log-field-head">
            <label htmlFor={offRoadmap ? 'log-topic' : 'log-about'}>{offRoadmap ? 'Topic' : 'Initiative'}</label>
            <button className="pill small-pill" aria-pressed={offRoadmap} onClick={() => setOffRoadmap(!offRoadmap)}>
              {offRoadmap && <Icon name="check" size={11} />} Not on the roadmap
            </button>
          </div>
          {offRoadmap
            ? <Combobox id="log-topic" options={topicOptions} value={topic} onChange={setTopic} placeholder="Search topics…" />
            : <Combobox id="log-about" options={aboutOptions} value={about} onChange={setAbout} placeholder="Search initiatives…" empty="No initiative matches. Use “Not on the roadmap”." />}
        </div>

        <div className="log-field">
          <span className="log-label" id="log-when">When</span>
          <div className="row gap">
            <div className="segmented" role="radiogroup" aria-labelledby="log-when">
              {(['today', 'yesterday', 'earlier'] as const).map((w) => (
                <button key={w} role="radio" aria-checked={when === w} aria-pressed={when === w} onClick={() => setWhen(w)}>
                  {w === 'today' ? 'Today' : w === 'yesterday' ? 'Yesterday' : 'Earlier…'}
                </button>
              ))}
            </div>
            {when === 'earlier' && (
              <input type="date" aria-label="Date" value={formatIso(Math.min(earlier, today))} max={formatIso(today)}
                onChange={(e) => { const d = parseIso(e.target.value); if (d !== null) setEarlier(d); }} />
            )}
          </div>
          {week !== weekOf(today) && (
            <p className="small muted">
              Goes into the week of <b>{weekLabel(week)}</b>.{sentWeeks.has(week) ? ' That week’s report is already posted, and this will show in it.' : ''}
            </p>
          )}
        </div>

        {people.length > 0 && (
          <div className="log-field">
            <label htmlFor="log-by">Logged by</label>
            <Combobox id="log-by" options={people} value={by} onChange={setBy} placeholder="Search people…" empty="No one in the team matches." />
          </div>
        )}

        <div className="modal-foot log-dialog-foot">
          <span className="small muted grow">{missing.length ? `Still needed: ${missing.join(', ')}` : 'Ready to log'}</span>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={missing.length > 0} onClick={submit}>Log it</button>
        </div>
      </div>
    </div>
  );
}
