import { useMemo, useState } from 'react';
import type { Doc, Item, NoteKind } from '@gantt/core';
import { addNote, describeDateChange, docToday, formatIso, formatShort, parseIso, readNotes, readTeam } from '@gantt/core';
import { Linkify } from './Linkify';
import { Icon } from './icons';

const KINDS: Array<[NoteKind, string]> = [['happened', 'Update'], ['delivered', 'Delivered'], ['problem', 'Problem'], ['risk', 'Risk'], ['decided', 'Decision']];
const LABEL: Record<string, string> = { happened: 'Update', delivered: 'Delivered', problem: 'Problem', risk: 'Risk', decided: 'Decided', moved: 'Moved' };
const ICON: Record<string, string> = { happened: 'comment', delivered: 'check', problem: 'alert', risk: 'alert', decided: 'diamond', moved: 'calendar' };
const SHOWN = 3;

/**
 * Updates on a phase's card: post one to the work log (about its initiative), and the latest ones, with its own date
 * changes. Each shows on one line; the whole text is on hover.
 */
export function PhaseUpdates({ doc, it, me, commit, onOpenLog }: {
  doc: Doc; it: Item;
  /** Who is posting (their id in the plan's team), when known. */
  me?: string;
  /** Without it the card only shows the updates. */
  commit?: (text: string, message: string) => void;
  onOpenLog?: () => void;
}) {
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const [kind, setKind] = useState<NoteKind>('happened');
  const [text, setText] = useState('');
  const today = docToday(doc);
  // The day it happened: today unless the person picks another (it then goes in that week's report).
  const [on, setOn] = useState(formatIso(today));
  const team = useMemo(() => readTeam(doc), [doc]);
  const feed = useMemo(() => {
    const notes = readNotes(doc).filter((n) => ini && n.about === ini.id).map((n) => ({
      key: `n${n.line}`, on: n.on, line: n.line, kind: n.kind as string, text: n.text,
      sub: n.doing ? `Doing: ${n.doing}` : n.need ? `Would help: ${n.need}` : undefined, by: n.by, resolved: n.resolved,
    }));
    const moves = doc.dateChanges.filter((c) => c.id === it.id).map((c) => {
      const v = describeDateChange(doc, c);
      return { key: `m${c.line}`, on: c.on, line: c.line, kind: 'moved', text: `${v.from} → ${v.to}`, sub: c.reason, by: c.by, resolved: false };
    });
    return [...notes, ...moves].sort((a, b) => b.on - a.on || b.line - a.line);
  }, [doc, ini, it.id]);
  if (!ini || (!commit && !feed.length)) return null;

  const post = () => {
    const t = text.trim();
    if (!t || !commit) return;
    const day = Math.min(parseIso(on) ?? today, today);
    commit(addNote(doc, { kind, on: day, ...(me ? { by: me } : {}), about: ini.id, aboutName: ini.title, text: t }), `Logged on ${ini.title}${day !== today ? ` (${formatShort(day)})` : ''}: ${t}`);
    setText('');
    setKind('happened');
    setOn(formatIso(today));
  };
  const nameOf = (id?: string) => (id ? team.people.find((p) => p.id === id)?.name.split(' ')[0] ?? id : null);

  return (
    <section className="pc-sec pc-updates" aria-label="Updates">
      <div className="pc-sec-head"><span>Updates</span></div>
      {commit && (
        <form className="pc-post" onSubmit={(e) => { e.preventDefault(); post(); }}
          onKeyDown={(e) => { if (e.key === 'Escape' && text) { e.stopPropagation(); setText(''); } }}>
          <div className="pc-post-row">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`What changed on ${ini.title}?`} aria-label={`Post an update on ${ini.title}`} maxLength={280} />
            <button type="submit" className="small primary" disabled={!text.trim()}>Post</button>
          </div>
          {text.trim() && (
            <div className="pc-kinds" role="group" aria-label="Kind of update">
              {KINDS.map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
              <input type="date" className="pc-on" aria-label="When it happened" title="When it happened" value={on} max={formatIso(today)} onChange={(e) => setOn(e.target.value || formatIso(today))} />
            </div>
          )}
        </form>
      )}
      {feed.slice(0, SHOWN).map((f) => {
        const full = f.sub ? `${f.text}\n${f.sub}` : f.text;
        return (
          <div key={f.key} className={`pc-update ${f.kind}${f.resolved ? ' resolved' : ''}`} title={full}>
            <span className="pc-update-icon"><Icon name={ICON[f.kind] ?? 'comment'} size={13} /></span>
            <div className="pc-update-body">
              <span className="pc-update-text"><b>{LABEL[f.kind] ?? f.kind}</b> <Linkify text={f.text} /></span>
              {f.sub && <span className="pc-update-sub"><Linkify text={f.sub} /></span>}
              <span className="pc-update-meta">{[nameOf(f.by), formatShort(f.on), f.resolved ? 'resolved' : null].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
        );
      })}
      {onOpenLog && feed.length > 0 && (
        <button className="link small pc-all" onClick={onOpenLog}>{feed.length > SHOWN ? `All ${feed.length} updates` : 'Open the log'} <Icon name="right" size={10} /></button>
      )}
    </section>
  );
}
