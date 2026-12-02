import { formatShort } from '@gantt/core';
import { type Board as BoardData, type BoardCard, COLUMNS, missingWords } from './overview';
import { Icon } from './icons';

/**
 * The high-level and external views: Shipped, Coming soon and Later, one card per initiative.
 * Clicking a card opens it in the side panel, where its description and customer words are written.
 */
export function Board({ board, onOpen, onAddWords, onKeepInternal }: {
  board: BoardData;
  /** Opens the initiative's details. Unset: read-only (a shared view). */
  onOpen?: (initiativeId: string) => void;
  /** External: write the customer words for this initiative. Unset: cards without words are just left out. */
  onAddWords?: (initiativeId: string) => void;
  /** External: keep this initiative from customers altogether. */
  onKeepInternal?: (initiativeId: string) => void;
}) {
  const external = board.mode === 'external';
  // A shared view only shows what customers would see; the person editing also sees what's missing.
  const nag = external && !!onAddWords;
  const missing = external ? missingWords(board) : [];

  const card = (c: BoardCard) => {
    if (c.needsWords) {
      if (!nag) return null;
      return (
        <article key={c.id} className="board-card needs-words">
          <span className="board-only-you"><Icon name="eye" size={13} /> Only you see this</span>
          <h3>{c.title}</h3>
          <p>{c.column === 'shipped' ? 'Shipped' : c.column === 'soon' ? 'Coming soon' : 'Planned'}, but it has no description for customers yet, so they won’t see it here or in a customer presentation.</p>
          <div className="row gap wrap">
            <button className="small primary" onClick={() => onAddWords!(c.id)}>Add a description</button>
            {onKeepInternal && <button className="small link" onClick={() => onKeepInternal(c.id)}>Keep it internal</button>}
          </div>
        </article>
      );
    }
    const body = (
      <>
        {c.whenText && <span className="board-when">{c.whenText}</span>}
        <h3>{c.title}</h3>
        {c.text ? <p>{c.text}</p> : !external && onOpen && <p className="faint">No description yet</p>}
        {!external && (
          <div className="board-meta">
            {[c.team, c.goal].filter(Boolean).map((x, k) => <span key={k}>{x}</span>)}
            {c.status && <span className={`board-chip ${c.status.tone}`}>{c.status.text}</span>}
            {c.undecided && <span className="board-chip">Undecided</span>}
          </div>
        )}
        {c.notes.map((n) => <p key={n} className="board-note">{n}</p>)}
      </>
    );
    return onOpen
      ? <button key={c.id} className={`board-card${c.status && c.status.tone !== 'ok' ? ` ${c.status.tone}` : ''}${c.undecided ? ' undecided' : ''}`} onClick={() => onOpen(c.id)}>{body}</button>
      : <article key={c.id} className="board-card">{body}</article>;
  };

  const span = board.horizon - board.today;
  const pct = (d: number) => `${Math.max(0, Math.min(100, ((d - board.today) / span) * 100))}%`;
  const launches = board.soon.filter((c) => c.when !== undefined && c.when >= board.today);

  return (
    <div className={`board${external ? ' external' : ''}`}>
      <p className="board-about">
        {external
          ? <><b>External.</b> What customers see: only work with a description for customers, by month. No teams, risks or freezes.</>
          : <><b>High level.</b> What shipped, what’s coming and what’s later, with what’s at risk. For inside the company.</>}
        {nag && missing.length > 0 && <span className="board-missing">{missing.length} need{missing.length === 1 ? 's' : ''} a description for customers</span>}
        {external && board.heldBack > 0 && <span className="faint"> · {board.heldBack} internal or undecided left out</span>}
      </p>

      {!external && (launches.length > 0 || board.freezes.length > 0) && (
        <section className="board-strip" aria-label="Next three months">
          <div className="board-strip-head"><b>Next three months</b><span className="faint">Launches and release freezes</span></div>
          <div className="board-track">
            {board.freezes.map((f) => (
              <div key={f.name + f.start} className="board-freeze" style={{ left: pct(f.start), width: `calc(${pct(f.end + 1)} - ${pct(f.start)})` }} title={`${f.name}: ${formatShort(f.start)} – ${formatShort(f.end)}`}>
                <span>{f.name}</span>
              </div>
            ))}
            <div className="board-axis" />
            {launches.map((c, k) => (
              <div key={c.id} className={`board-launch ${c.status?.tone ?? 'ok'}`} style={{ left: pct(c.when!) }} title={`${c.title}: ${c.whenText}`}>
                <i /><span style={{ top: k % 2 ? 30 : 0 }}>{c.title}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="board-cols">
        {COLUMNS.map((col) => {
          const cards = board[col.key];
          return (
            <section key={col.key} className="board-col" aria-label={col.title}>
              <h2><i className={`dot ${col.key}`} />{external ? col.external : col.title}<small>{external ? col.externalHint : col.hint}</small></h2>
              {cards.map(card)}
              {!cards.some((c) => !c.needsWords || nag) && <p className="faint small">Nothing here yet.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
