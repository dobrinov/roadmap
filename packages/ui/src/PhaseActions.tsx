import { useEffect, useRef, useState } from 'react';
import type { Dependant, Doc, Item } from '@gantt/core';
import { isEvent, itemTitle, openBefore, setBlocked, setDone, setDoneWithBefore, setFixed, setItemBy, setItemLane, setReady, whatWaitsOn } from '@gantt/core';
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
 * The foot of a phase's card: Mark done, and the rest in a menu (agreed date, when ready, blocked, who does it,
 * its line, the initiative's settings, delete). Anything that needs a question answered first (finishing earlier
 * work, why it's blocked, who it waits on) asks right here in the card.
 */
export function PhaseActions({ doc, it, commit, onDelete, waiting, onOpenInitiative }: {
  doc: Doc; it: Item;
  commit: (text: string, message: string) => void;
  onDelete: () => void;
  /** What waits on it, here and in other teams' plans (when known). Defaults to this plan's. */
  waiting?: Dependant[];
  onOpenInitiative?: () => void;
}) {
  const [open, setOpen] = useState<null | 'done' | 'block' | 'delete' | 'by'>(null);
  const [menu, setMenu] = useState(false);
  const [reason, setReason] = useState('');
  const [by, setBy] = useState(it.by ?? '');
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  const name = itemTitle(doc, it);
  const ms = isEvent(doc, it);
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId)!;
  const ph = doc.phaseById.get(it.phase);
  const before = openBefore(doc, it.id);
  const show = (p: 'done' | 'block' | 'delete' | 'by') => { setMenu(false); setOpen(open === p ? null : p); };
  const waiters = waiting ?? whatWaitsOn(doc, it.id);
  const act = (f: () => void) => () => { setMenu(false); f(); };
  // Deleting cuts the links of whatever waits on it, so ask first and say what that is.
  const remove = () => (waiters.length ? show('delete') : (setMenu(false), onDelete()));
  const done = () => {
    // Work before it is still open: ask whether to finish that too.
    if (!it.done && before.length) { show('done'); return; }
    commit(setDone(doc, it.id, !it.done), `${name} marked ${it.done ? 'open' : 'done'}`);
  };
  const blocked = !!ini.blocked;
  const byWord = ph?.anywhere ? 'Waiting on' : 'Done by';
  return (
    <>
      <div className="pc-actions">
        <button className={`small pc-done${it.done ? ' on' : ''}`} aria-pressed={it.done} onClick={done}
          data-tip={it.done ? 'Click to reopen' : before.length ? `${before.length} thing${before.length === 1 ? '' : 's'} before it ${before.length === 1 ? 'is' : 'are'} still open` : undefined}>
          <Icon name="check" size={14} /> {it.done ? 'Done' : 'Mark done'}
        </button>
        <span className="grow" />
        <div className="pc-menu-wrap" ref={menuRef}>
          <button className="icon-btn small" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} data-tip="More" onClick={() => setMenu(!menu)}>
            <Icon name="more" size={16} strokeWidth={2.2} />
          </button>
          {menu && (
            <div className="pc-menu" role="menu" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } }}>
              {ms && (
                <button role="menuitem" onClick={act(() => commit(setFixed(doc, it.id, !it.fixed), it.fixed ? `${name} is now a goal that can move` : `${name} is now agreed by everyone`))}>
                  <Icon name="diamond" size={14} /> {it.fixed ? 'Make it a goal that can move' : 'Agreed by everyone'}
                </button>
              )}
              {ms && (it.ready || it.after.length > 0) && (
                <button role="menuitem" onClick={act(() => commit(setReady(doc, it.id, !it.ready), it.ready ? `${name} has a date again` : `${name} happens when ready`))}>
                  <Icon name="calendar" size={14} /> {it.ready ? 'Give it a date' : 'Happen when ready'}
                </button>
              )}
              <button role="menuitem" onClick={() => (blocked ? act(() => commit(setBlocked(doc, ini.id, null), `${ini.title} is no longer blocked`))() : show('block'))}>
                <Icon name="blocked" size={14} /> {blocked ? `Unblock ${ini.title}` : `Mark ${ini.title} blocked…`}
              </button>
              <button role="menuitem" onClick={() => { setBy(it.by ?? ''); show('by'); }}>
                <Icon name="users" size={14} /> {it.by ? `${byWord} ${it.by}…` : `${byWord}…`}
              </button>
              {it.lane && (
                <button role="menuitem" onClick={act(() => commit(setItemLane(doc, it.id, null), `${name} goes on whichever line fits`))}>
                  <Icon name="lanes" size={14} /> Put it on any line
                </button>
              )}
              {onOpenInitiative && (
                <button role="menuitem" onClick={act(onOpenInitiative)}><Icon name="settings" size={14} /> {ini.title} settings</button>
              )}
              <button role="menuitem" className="danger-text" onClick={remove}><Icon name="trash" size={14} /> Delete</button>
            </div>
          )}
        </div>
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
          ) : open === 'by' ? (
            <form className="block-form" onSubmit={(e) => {
              e.preventDefault();
              const v = by.trim();
              if (v !== (it.by ?? '')) commit(setItemBy(doc, it.id, v || null), v ? `${name} ${ph?.anywhere ? 'waits on' : 'is done by'} ${v}` : `${name}: cleared who ${ph?.anywhere ? 'it waits on' : 'does it'}`);
              setOpen(null);
            }}>
              <input autoFocus value={by} onChange={(e) => setBy(e.target.value)} aria-label={byWord} placeholder={ph?.anywhere ? 'e.g. Apple, Legal' : 'e.g. Mobile team (empty: your team)'} />
              <button type="submit" className="primary small">Save</button>
            </form>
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
