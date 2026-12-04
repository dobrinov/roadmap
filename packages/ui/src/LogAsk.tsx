import { useState } from 'react';
import type { DateChangeView, DateMove, DateMoveNote } from '@gantt/core';

/**
 * "Log it?": asked when dates move. The person can say why (a reason is the part stakeholders ask about), and mark
 * a re-scope so a phase cut short isn't shown as good news.
 */
export function LogAsk({ moves, onAnswer }: {
  moves: Array<DateChangeView<DateMove>>;
  onAnswer: (log: boolean, note?: DateMoveNote) => void;
}) {
  const [reason, setReason] = useState('');
  const [rescope, setRescope] = useState(false);
  const one = moves.length === 1;
  const log = () => onAnswer(true, { reason: reason.trim() || undefined, rescope });
  return (
    <div className="log-ask" role="dialog" aria-label="Log date change">
      <div className="log-ask-text">
        <b>{one ? `${moves[0]!.title} moved` : `${moves.length} dates moved`}</b>
        <ul>
          {moves.slice(0, 4).map((v) => (
            <li key={v.change.id}>{!one && <>{v.title}: </>}<s>{v.from}</s> → {v.to} <span className={`rv-shift ${v.tone}`}>{v.shift}</span></li>
          ))}
          {moves.length > 4 && <li className="faint">and {moves.length - 4} more</li>}
        </ul>
        <span className="muted">Log {one ? 'it' : 'them'}? Logged changes go into the Log and the weekly update.</span>
      </div>
      <input className="log-ask-reason" aria-label="Why did it move? (optional)" placeholder="Why did it move? (optional)" value={reason}
        onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') log(); }} />
      <label className="log-ask-rescope small muted" title="The work itself changed, so an earlier or shorter phase isn’t shown as progress">
        <input type="checkbox" checked={rescope} onChange={(e) => setRescope(e.target.checked)} /> The scope changed (re-scope)
      </label>
      <div className="log-ask-actions">
        <button className="small" onClick={() => onAnswer(false)}>Don’t log</button>
        <button className="small primary" onClick={log}>Log {one ? 'it' : 'them'}</button>
      </div>
    </div>
  );
}

/** "Log it?": asked when something is marked done, so it can go into the weekly update. Saying no logs nothing. */
export function DoneAsk({ titles, onAnswer }: { titles: string[]; onAnswer: (log: boolean) => void }) {
  const one = titles.length === 1;
  return (
    <div className="log-ask" role="dialog" aria-label="Log what was done">
      <div className="log-ask-text">
        <b>{one ? `${titles[0]} is done` : `${titles.length} things are done`}</b>
        {!one && (
          <ul>
            {titles.slice(0, 4).map((t) => <li key={t}>{t}</li>)}
            {titles.length > 4 && <li className="faint">and {titles.length - 4} more</li>}
          </ul>
        )}
        <span className="muted">Log it as delivered? It goes into the Log and the weekly update.</span>
      </div>
      <div className="log-ask-actions">
        <button className="small" onClick={() => onAnswer(false)}>Don’t log</button>
        <button className="small primary" onClick={() => onAnswer(true)}>Log it…</button>
      </div>
    </div>
  );
}
