import { useState } from 'react';
import type { DateChangeView, DateLogNotes, DateMove } from '@gantt/core';

/**
 * "Log it?": asked when dates move. Moves made together are logged together, as one entry in the Log: one why for
 * all of them (the part stakeholders ask about), and any of them can have a why of its own. A re-scope says the work
 * itself changed, so a phase cut short isn't shown as good news. All of it is optional: it can be added in the Log later.
 */
export function LogAsk({ moves, onAnswer }: {
  moves: Array<DateChangeView<DateMove>>;
  onAnswer: (log: boolean, note?: DateLogNotes) => void;
}) {
  const [reason, setReason] = useState('');
  const [rescope, setRescope] = useState(false);
  /** Moves given a why of their own (open, maybe still empty). */
  const [own, setOwn] = useState<Record<string, string>>({});
  const one = moves.length === 1;
  const log = () => {
    const shared = reason.trim() || undefined;
    const each = Object.fromEntries(Object.entries(own).filter(([, r]) => r.trim()).map(([id, r]) => [id, { reason: r.trim(), rescope }]));
    onAnswer(true, { reason: shared, rescope, each });
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') log(); };
  return (
    <div className="log-ask" role="dialog" aria-label="Log date change">
      <div className="log-ask-text">
        <b>{one ? `${moves[0]!.title} moved` : `Log ${moves.length} date changes`}</b>
        <span className="muted">{one ? 'Log it?' : 'One entry in the Log.'} Saying why is optional: you can add it in the Log later.</span>
      </div>
      <input className="log-ask-reason" autoFocus aria-label={one ? `Why did ${moves[0]!.title} move? (optional)` : 'Why did they move? (optional)'}
        placeholder={one ? 'Why did it move? (optional)' : 'Why did they move? (optional)'} value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={enter} />
      <ul className="log-ask-moves">
        {moves.map((v) => {
          const mine = own[v.change.id];
          return (
            <li key={v.change.id}>
              <div className="log-ask-move">
                <span className="grow">{!one && <b>{v.title}: </b>}<s>{v.from}</s> → {v.to} <span className={`rv-shift ${v.tone}`}>{v.shift}</span></span>
                {!one && mine === undefined && <button className="link small" onClick={() => setOwn({ ...own, [v.change.id]: '' })}>Own reason</button>}
              </div>
              {mine !== undefined && (
                <input className="log-ask-reason" autoFocus aria-label={`Why did ${v.title} move? (optional)`} placeholder={`Why did ${v.title} move?`} value={mine}
                  onChange={(e) => setOwn({ ...own, [v.change.id]: e.target.value })} onKeyDown={enter} />
              )}
            </li>
          );
        })}
      </ul>
      <div className="log-ask-actions">
        <label className="small muted log-ask-scope" title="The work itself changed, so an earlier or shorter phase isn’t shown as progress">
          <input type="checkbox" checked={rescope} onChange={(e) => setRescope(e.target.checked)} /> Re-scope, not a slip
        </label>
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

/** Everything in a goal is done: put it away? It leaves the chart and the weekly reports, and stays in the file. */
export function ArchiveAsk({ titles, onAnswer }: { titles: string[]; onAnswer: (archive: boolean) => void }) {
  const one = titles.length === 1;
  return (
    <div className="log-ask" role="dialog" aria-label="Archive finished goals">
      <div className="log-ask-text">
        <b>{one ? `Everything in ${titles[0]} is done` : `Everything in ${titles.join(' and ')} is done`}</b>
        <span className="muted">Archive {one ? 'the goal' : 'them'}? {one ? 'It leaves' : 'They leave'} the chart and the weekly reports; the log keeps what happened. Show done brings {one ? 'it' : 'them'} back.</span>
      </div>
      <div className="log-ask-actions">
        <button className="small" onClick={() => onAnswer(false)}>Keep {one ? 'it' : 'them'}</button>
        <button className="small primary" onClick={() => onAnswer(true)}>Archive</button>
      </div>
    </div>
  );
}
