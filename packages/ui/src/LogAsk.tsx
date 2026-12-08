import { useState } from 'react';
import type { DateChangeView, DateLogNotes, DateMove, DateMoveNote } from '@gantt/core';

/**
 * "Log it?": asked when dates move. Each change can have its own why (the part stakeholders ask about) and be marked
 * a re-scope, so a phase cut short isn't shown as good news. Both are optional: they can be added in the Log later.
 */
export function LogAsk({ moves, onAnswer }: {
  moves: Array<DateChangeView<DateMove>>;
  onAnswer: (log: boolean, note?: DateLogNotes) => void;
}) {
  const [each, setEach] = useState<Record<string, DateMoveNote>>({});
  const one = moves.length === 1;
  const set = (id: string, patch: DateMoveNote) => setEach((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const log = () => onAnswer(true, { each: Object.fromEntries(Object.entries(each).map(([id, n]) => [id, { reason: n.reason?.trim() || undefined, rescope: !!n.rescope }])) });
  return (
    <div className="log-ask" role="dialog" aria-label="Log date change">
      <div className="log-ask-text">
        <b>{one ? `${moves[0]!.title} moved` : `${moves.length} dates moved`}</b>
        <span className="muted">Log {one ? 'it' : 'them'}? Logged changes go into the Log and the weekly report. Saying why is optional: you can add it in the Log later.</span>
      </div>
      <ul className="log-ask-moves">
        {moves.map((v) => {
          const n = each[v.change.id] ?? {};
          return (
            <li key={v.change.id}>
              <div>{!one && <b>{v.title}: </b>}<s>{v.from}</s> → {v.to} <span className={`rv-shift ${v.tone}`}>{v.shift}</span></div>
              <div className="log-ask-why">
                <input className="log-ask-reason" aria-label={`Why did ${v.title} move? (optional)`} placeholder="Why did it move? (optional)" value={n.reason ?? ''}
                  onChange={(e) => set(v.change.id, { reason: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') log(); }} />
                <label className="small muted" title="The work itself changed, so an earlier or shorter phase isn’t shown as progress">
                  <input type="checkbox" checked={!!n.rescope} onChange={(e) => set(v.change.id, { rescope: e.target.checked })} /> Re-scope
                </label>
              </div>
            </li>
          );
        })}
      </ul>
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
