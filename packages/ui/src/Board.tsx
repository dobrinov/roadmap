import { useEffect, useRef, useState } from 'react';
import { formatShort } from '@gantt/core';
import { type Board as BoardData, type BoardCard, COLUMNS, REACHES, columnHint, missingWords, reachLabel, reachStop, reachText, stripLabels, stripTicks } from './overview';
import { Icon } from './icons';

/**
 * The high-level and external views: Shipped, Coming soon and Later, one card per initiative.
 * Clicking a card opens it in the side panel, where its description and customer words are written.
 */
export function Board({ board, onOpen, onAddWords, onKeepInternal, onReach }: {
  board: BoardData;
  /** High level: change how far back and ahead it looks (days). Unset: no slider. */
  onReach?: (days: number) => void;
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
          <p>No description for customers
            <span className="info-dot" tabIndex={0} data-tip={`${c.column === 'shipped' ? 'Shipped' : c.column === 'soon' ? 'Coming soon' : 'Planned'}, but customers won’t see it here or in a customer presentation until it has a description for them.`}><Icon name="info" size={14} /></span>
          </p>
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
            {c.status && (c.notes.length
              // What needs a look, on hover: the card stays short.
              ? <span className={`board-chip ${c.status.tone} board-flag`} data-tip={c.notes.length > 1 ? c.notes.map((n) => `• ${n}`).join('\n') : c.notes[0]} aria-label={`${c.status.text}: ${c.notes.join('. ')}`} tabIndex={0}><Icon name="alert" size={12} />{c.status.text}</span>
              : <span className={`board-chip ${c.status.tone}`}>{c.status.text}</span>)}
            {c.undecided && <span className="board-chip">Undecided</span>}
          </div>
        )}
      </>
    );
    return onOpen
      ? <button key={c.id} className={`board-card${c.status && c.status.tone !== 'ok' ? ` ${c.status.tone}` : ''}${c.undecided ? ' undecided' : ''}`} onClick={() => onOpen(c.id)}>{body}</button>
      : <article key={c.id} className="board-card">{body}</article>;
  };

  const span = board.horizon - board.today;
  const pct = (d: number) => `${Math.max(0, Math.min(100, ((d - board.today) / span) * 100))}%`;
  // Names are laid out in rows against the strip's real width, so launches close together never overlap.
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const { labels, rows } = stripLabels(board, width || 1000);
  const ROW = 18;
  /** The line the diamonds sit on, below every row of names. */
  const axis = rows * ROW + 20;

  return (
    <div className={`board${external ? ' external' : ''}`}>
      <p className="board-about">
        {external
          ? <><b>Customers</b><span className="info-dot" tabIndex={0} data-tip="What customers see: only work with a description for customers. Coming soon needs an agreed launch date with nothing blocking it; the rest shows under Later, without a date."><Icon name="info" size={14} /></span></>
          : <><b>Management</b><span className="info-dot" tabIndex={0} data-tip="What shipped, what’s coming and what’s later, with what’s at risk. For inside the company."><Icon name="info" size={14} /></span></>}
        {!external && onReach && (
          <label className="board-reach">
            <span>Look back and ahead</span>
            <input type="range" min={0} max={REACHES.length - 1} step={1} value={reachStop(board.reach)}
              aria-valuetext={reachText(board.reach)}
              onChange={(e) => onReach(REACHES[Number(e.target.value)]!.days)} />
            <b>{reachText(board.reach)}</b>
          </label>
        )}
        {nag && missing.length > 0 && <span className="board-missing">{missing.length} need{missing.length === 1 ? 's' : ''} a description for customers</span>}
        {external && board.heldBack > 0 && <span className="faint"> · {board.heldBack} internal or undecided left out</span>}
      </p>

      {!external && (labels.length > 0 || board.freezes.length > 0) && (
        <section className="board-strip" aria-label={`Next ${reachLabel(board.reach)}`}>
          <div className="board-strip-head"><b>Next {reachLabel(board.reach)}</b><span className="faint">Launches and release freezes</span></div>
          <div className="board-track" ref={track} style={{ height: axis + 44 }}>
            {board.freezes.map((f) => (
              <div key={f.name + f.start} className="board-freeze" style={{ left: pct(f.start), width: `calc(${pct(f.end + 1)} - ${pct(f.start)})` }} title={`${f.name}: ${formatShort(f.start)} – ${formatShort(f.end)}`}>
                <span>{f.name}</span>
              </div>
            ))}
            <div className="board-axis" style={{ top: axis }} />
            {stripTicks(board).map((t) => (
              <div key={t.day} className={`board-tick${t.at === 0 ? ' today' : ''}`} style={{ left: `${t.at * 100}%`, top: axis }}>
                <span>{t.label}</span>
              </div>
            ))}
            {labels.map((l) => {
              const top = axis - 22 - l.row * ROW;
              return (
                <div key={l.id} className={`board-launch ${l.tone}`} style={{ left: l.x }} title={`${l.title}: ${l.whenText}`}>
                  <b style={{ top: top + 12, height: axis - top - 12 }} />
                  <span style={{ top, ...(l.side === 'right' ? { left: -4 } : { right: -4 }) }}>{l.title}</span>
                  <i style={{ top: axis - 5 }} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="board-cols">
        {COLUMNS.map((col) => {
          const cards = board[col.key];
          return (
            <section key={col.key} className="board-col" aria-label={col.title}>
              <h2><i className={`dot ${col.key}`} />{external ? col.external : col.title}<small>{columnHint(board, col.key)}</small></h2>
              {cards.map(card)}
              {!cards.some((c) => !c.needsWords || nag) && <p className="faint small">Nothing here yet.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
