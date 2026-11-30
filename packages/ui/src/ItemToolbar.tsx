import { useState, type ReactNode } from 'react';
import { Icon } from './icons';

/**
 * The actions at the bottom of a phase's card: done, agreed date and blocked as icon buttons, and a
 * Comment button. Blocking and commenting open inside the card; nothing else is shown until asked for.
 */
export function ItemToolbar({ done, agreed, initiative, blockedReason, openBefore = [], onDone, onDoneAll, onAgreed, onBlock, comment, extra }: {
  done: boolean;
  /** Unfinished work that comes before this item; it can't be done until that is. */
  openBefore?: string[];
  /** Marks this item and all of `openBefore` done. */
  onDoneAll?: () => void;
  agreed: boolean;
  initiative: string;
  /** The initiative's blocked reason ('' when none was given); undefined when it isn't blocked. */
  blockedReason?: string;
  onDone: () => void;
  onAgreed: () => void;
  onBlock: (reason: string | null) => void;
  /** The comment box, shown when Comment is pressed; none while Claude isn't connected. */
  comment?: ReactNode;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState<null | 'comment' | 'block' | 'done'>(null);
  const [reason, setReason] = useState('');
  const blocked = blockedReason !== undefined;
  const toggle = (p: 'comment' | 'block' | 'done') => setOpen(open === p ? null : p);
  // Done needs everything before it to be done; if it isn't, ask first.
  const pressDone = () => (!done && openBefore.length ? toggle('done') : onDone());
  return (
    <>
      <div className="pc-actions">
        <button className="pc-icon" aria-pressed={done || open === 'done'} onClick={pressDone} aria-label={done ? 'Mark open' : 'Mark done'}
          data-tip={done ? 'Mark open' : openBefore.length ? `Mark done · ${openBefore.length} thing${openBefore.length === 1 ? '' : 's'} before it ${openBefore.length === 1 ? 'is' : 'are'} still open` : 'Mark done'}>
          <Icon name="check" size={16} strokeWidth={1.7} />
        </button>
        <button className="pc-icon" aria-pressed={agreed} onClick={onAgreed}
          data-tip={agreed ? 'Agreed by all stakeholders · click to make it a goal' : 'Mark as agreed by all stakeholders'}
          aria-label={agreed ? 'Make it a goal that may move' : 'Mark as agreed by all stakeholders'}>
          <Icon name="handshake" size={20} strokeWidth={1.2} />
        </button>
        <button className={`pc-icon${blocked ? ' risk' : ''}`} aria-pressed={blocked || open === 'block'}
          data-tip={blocked ? `Unblock${blockedReason ? ` (${blockedReason})` : ''}` : `Mark ${initiative} as blocked`}
          aria-label={blocked ? `Unblock ${initiative}` : `Mark ${initiative} as blocked`}
          onClick={() => (blocked ? onBlock(null) : toggle('block'))}>
          <Icon name="blocked" size={16} strokeWidth={1.6} />
        </button>
        {extra}
        <span className="grow" />
        {comment && (
          <button className="pc-comment" aria-pressed={open === 'comment'} onClick={() => toggle('comment')}>
            <Icon name="comment" size={14} strokeWidth={1.6} /> Comment
          </button>
        )}
      </div>
      {open && (
        <div className="pc-panel" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(null); } }}>
          {open === 'done' ? (
            <div className="done-check">
              <p>{openBefore.length === 1 ? 'This comes before it and isn\'t done yet:' : `These ${openBefore.length} come before it and aren't done yet:`}</p>
              <ul>{openBefore.slice(0, 6).map((t) => <li key={t}>{t}</li>)}{openBefore.length > 6 && <li>and {openBefore.length - 6} more</li>}</ul>
              <div className="row gap">
                <button className="primary small" onClick={() => { setOpen(null); onDoneAll?.(); }}>Mark all done</button>
                <button className="small" onClick={() => setOpen(null)}>Cancel</button>
              </div>
            </div>
          ) : open === 'comment' ? comment : (
            <form className="block-form" onSubmit={(e) => { e.preventDefault(); if (!reason.trim()) return; onBlock(reason.trim()); setOpen(null); setReason(''); }}>
              <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} aria-label={`Why is ${initiative} blocked?`}
                placeholder={`Why is ${initiative} blocked?`} />
              <button type="submit" className="primary small" disabled={!reason.trim()} data-tip={reason.trim() ? undefined : 'Say why, so everyone knows what it waits on'}>Block</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
