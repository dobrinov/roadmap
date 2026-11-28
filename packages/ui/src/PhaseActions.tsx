import type { Doc, Item } from '@gantt/core';
import { isEvent, itemTitle, openBefore, setDone, setFixed, setItemDates } from '@gantt/core';
import { Icon } from './icons';

/** The quick actions on a phase's card: done, agreed, a week earlier or later, all details, delete. */
export function PhaseActions({ doc, it, commit, onDetails, onDelete }: {
  doc: Doc; it: Item;
  commit: (text: string, message: string) => void;
  onDetails: () => void;
  onDelete: () => void;
}) {
  const name = itemTitle(doc, it);
  const ms = isEvent(doc, it);
  const shift = (days: number) => commit(setItemDates(doc, it.id, it.start + days, it.end + days), `${name} moved a week ${days < 0 ? 'earlier' : 'later'}`);
  const done = () => {
    // Work before it is still open: the details panel asks whether to finish that too.
    if (!it.done && openBefore(doc, it.id).length) { onDetails(); return; }
    commit(setDone(doc, it.id, !it.done), `${name} marked ${it.done ? 'open' : 'done'}`);
  };
  return (
    <div className="pc-actions">
      <button className="pc-icon" aria-pressed={it.done} data-tip={it.done ? 'Done · click to reopen' : 'Mark done'} aria-label={it.done ? 'Reopen' : 'Mark done'} onClick={done}>
        <Icon name="check" size={16} />
      </button>
      {ms && (
        <button className="pc-icon" aria-pressed={it.fixed} data-tip={it.fixed ? 'Agreed by everyone · click to make it a goal' : 'Mark as agreed by everyone'} aria-label="Agreed date"
          onClick={() => commit(setFixed(doc, it.id, !it.fixed), it.fixed ? `${name} is now a goal that can move` : `${name} is now agreed by everyone`)}>
          <Icon name="diamond" size={15} />
        </button>
      )}
      <button className="pc-comment" data-tip="A week earlier" onClick={() => shift(-7)}>−1w</button>
      <button className="pc-comment" data-tip="A week later" onClick={() => shift(7)}>+1w</button>
      <span className="grow" />
      <button className="pc-icon" data-tip="Delete" aria-label="Delete" onClick={onDelete}><Icon name="trash" size={15} /></button>
      <button className="pc-comment" onClick={onDetails}>Details <Icon name="right" size={11} /></button>
    </div>
  );
}
