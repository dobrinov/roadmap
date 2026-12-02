import { useState } from 'react';
import type { Dependant, Doc, Item } from '@gantt/core';
import { isEvent, itemTitle, openBefore, setBlocked, setDone, setDoneWithBefore, setFixed, setItemDates, setReady, whatWaitsOn } from '@gantt/core';
import { Icon } from './icons';

/** "Beta" or "Promo build (Growth)": what waits on a phase, with the team when it is in another plan. */
const waiterName = (d: Dependant) => (d.team ? `${d.title} (${d.team})` : d.title);

/** After "Delete X?": what waits on it, whose link to it goes too. Empty when nothing does. */
export function deleteNote(waiting: Dependant[]): string {
  if (!waiting.length) return '';
  const names = waiting.slice(0, 3).map(waiterName);
  const list = waiting.length > 3 ? `${names.join(', ')} and ${waiting.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]!;
  return ` ${list} ${waiting.length === 1 ? 'waits' : 'wait'} on it, and ${waiting.length === 1 ? 'its link' : 'their links'} to it will go too.`;
}

/**
 * The quick actions on a phase's card: done, agreed, blocked, a week earlier or later, delete.
 * Anything that needs a question answered first (finishing earlier work, why it's blocked) asks right here in the card.
 */
export function PhaseActions({ doc, it, commit, onDelete, waiting }: {
  doc: Doc; it: Item;
  commit: (text: string, message: string) => void;
  onDelete: () => void;
  /** What waits on it, here and in other teams' plans (when known). Defaults to this plan's. */
  waiting?: Dependant[];
}) {
  const [open, setOpen] = useState<null | 'done' | 'block' | 'delete'>(null);
  const [reason, setReason] = useState('');
  const name = itemTitle(doc, it);
  const ms = isEvent(doc, it);
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId)!;
  const before = openBefore(doc, it.id);
  const toggle = (p: 'done' | 'block' | 'delete') => setOpen(open === p ? null : p);
  const waiters = waiting ?? whatWaitsOn(doc, it.id);
  // Deleting cuts the links of whatever waits on it, so ask first and say what that is.
  const remove = () => (waiters.length ? toggle('delete') : onDelete());
  const shift = (days: number) => commit(setItemDates(doc, it.id, it.start + days, it.end + days), `${name} moved a week ${days < 0 ? 'earlier' : 'later'}`);
  const done = () => {
    // Work before it is still open: ask whether to finish that too.
    if (!it.done && before.length) { toggle('done'); return; }
    commit(setDone(doc, it.id, !it.done), `${name} marked ${it.done ? 'open' : 'done'}`);
  };
  const blocked = !!ini.blocked;
  return (
    <>
      <div className="pc-actions">
        <button className="pc-icon" aria-pressed={it.done || open === 'done'} onClick={done} aria-label={it.done ? 'Reopen' : 'Mark done'}
          data-tip={it.done ? 'Done · click to reopen' : before.length ? `Mark done · ${before.length} thing${before.length === 1 ? '' : 's'} before it ${before.length === 1 ? 'is' : 'are'} still open` : 'Mark done'}>
          <Icon name="check" size={16} />
        </button>
        {ms && (
          <button className="pc-icon" aria-pressed={it.fixed} data-tip={it.fixed ? 'Agreed by everyone · click to make it a goal' : 'Mark as agreed by everyone'} aria-label="Agreed date"
            onClick={() => commit(setFixed(doc, it.id, !it.fixed), it.fixed ? `${name} is now a goal that can move` : `${name} is now agreed by everyone`)}>
            <Icon name="diamond" size={15} />
          </button>
        )}
        {ms && (it.ready || it.after.length > 0) && (
          <button className={`pc-comment${it.ready ? ' ready' : ''}`} aria-pressed={!!it.ready}
            data-tip={it.ready ? 'Happens when what it waits on is done, and moves with it · click to give it a date' : 'Happen as soon as what it waits on is done, and move with it'}
            onClick={() => commit(setReady(doc, it.id, !it.ready), it.ready ? `${name} has a date again` : `${name} happens when ready`)}>When ready</button>
        )}
        <button className={`pc-icon${blocked ? ' risk' : ''}`} aria-pressed={blocked || open === 'block'}
          data-tip={blocked ? `Unblock ${ini.title}` : `Mark ${ini.title} as blocked`} aria-label={blocked ? `Unblock ${ini.title}` : `Mark ${ini.title} as blocked`}
          onClick={() => (blocked ? commit(setBlocked(doc, ini.id, null), `${ini.title} is no longer blocked`) : toggle('block'))}>
          <Icon name="blocked" size={16} strokeWidth={1.6} />
        </button>
        <button className="pc-comment" data-tip="A week earlier" onClick={() => shift(-7)}>−1w</button>
        <button className="pc-comment" data-tip="A week later" onClick={() => shift(7)}>+1w</button>
        <span className="grow" />
        <button className="pc-icon" data-tip="Delete" aria-label="Delete" aria-pressed={open === 'delete'} onClick={remove}><Icon name="trash" size={15} /></button>
      </div>
      {open && (
        <div className="pc-panel" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(null); } }}>
          {open === 'delete' ? (
            <div className="done-check">
              <p>Delete {name}? {waiters.length === 1 ? 'This waits on it and will lose its link to it:' : `These ${waiters.length} wait on it and will lose their links to it:`}</p>
              <ul>{waiters.slice(0, 6).map((w, i) => <li key={i}>{waiterName(w)}</li>)}{waiters.length > 6 && <li>and {waiters.length - 6} more</li>}</ul>
              <div className="row gap">
                <button className="small danger" onClick={() => { setOpen(null); onDelete(); }}>Delete</button>
                <button className="small" autoFocus onClick={() => setOpen(null)}>Cancel</button>
              </div>
            </div>
          ) : open === 'done' ? (
            <div className="done-check">
              <p>{before.length === 1 ? 'This comes before it and isn\'t done yet:' : `These ${before.length} come before it and aren't done yet:`}</p>
              <ul>{before.slice(0, 6).map((b) => <li key={b.id}>{itemTitle(doc, b)}</li>)}{before.length > 6 && <li>and {before.length - 6} more</li>}</ul>
              <div className="row gap">
                <button className="primary small" onClick={() => { setOpen(null); commit(setDoneWithBefore(doc, it.id), `${name} marked done, with ${before.length} before it`); }}>Mark all done</button>
                <button className="small" onClick={() => setOpen(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <form className="block-form" onSubmit={(e) => { e.preventDefault(); if (!reason.trim()) return; commit(setBlocked(doc, ini.id, reason.trim()), `${ini.title} marked blocked: ${reason.trim()}`); setOpen(null); setReason(''); }}>
              <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} aria-label={`Why is ${ini.title} blocked?`} placeholder={`Why is ${ini.title} blocked?`} />
              <button type="submit" className="primary small" disabled={!reason.trim()}>Block</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
