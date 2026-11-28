import { useEffect, useState } from 'react';
import { compactDiff, describeChanges, diffLines, parse } from '@gantt/core';
import type { Platform, Revision, SaveMeta } from '../platform';
import { Icon } from '../icons';

function when(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `Today ${time}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}

export function HistoryPanel({ platform, path, current, onRevert, onClose, compare, onCompare }: {
  platform: Platform; path: string; current: string; onRevert: (text: string, meta: SaveMeta) => Promise<void>; onClose: () => void;
  /** Whether the chart shows where things were at the baseline. */
  compare?: boolean; onCompare?: (on: boolean) => void;
}) {
  const [revs, setRevs] = useState<Revision[]>([]);
  const [sel, setSel] = useState(0);
  const [showDiff, setShowDiff] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  useEffect(() => { platform.history(path).then((r) => setRevs(r)); }, [platform, path, current]);

  const rev = revs[sel];
  const prev = revs[sel + 1];
  const changes = rev && prev ? describeChanges(parse(prev.text), parse(rev.text)) : [];
  const diff = rev ? compactDiff(diffLines(prev?.text ?? '', rev.text)) : [];

  return (
    <aside className="side wide" aria-label="History">
      <div className="side-head">
        <h2>History</h2>
        <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
      </div>
      <div className="side-body">
      <p className="muted small">Every change is kept: yours, Claude’s, and edits made to the file anywhere else. Going back adds a new entry, so nothing is lost.</p>
      {revs.length === 0 && <p className="muted">No changes yet.</p>}
      {onCompare && revs.some((r) => r.baseline) && (
        <button className="tog" aria-pressed={!!compare} onClick={() => onCompare(!compare)}>
          <span className="tic"><Icon name="star" size={14} /></span>
          <span className="tog-text"><b>Compare with “{revs.find((r) => r.baseline)!.baseline}”</b><small>Grey lines under the bars show where things were then.</small></span>
        </button>
      )}
      <div className="history">
        <ol className="rev-list">
          {revs.map((r, i) => (
            <li key={r.id}>
              <button className={`rev${i === sel ? ' on' : ''}`} onClick={() => { setSel(i); setConfirm(false); }} title={r.source}>
                <span className="rev-msg">{r.message}{r.baseline && <span className="baseline"> · {r.baseline}</span>}</span>
                <span className="rev-meta">{r.author === 'claude' ? 'Claude' : 'You'} · {when(r.at)}{i === 0 ? ' · current' : ''}</span>
              </button>
            </li>
          ))}
        </ol>
        {rev && (
          <div className="rev-detail">
            {changes.length > 0 ? (
              <div className="changes">
                {changes.map((c, i) => <div key={i} className="change"><span>{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>)}
              </div>
            ) : <p className="muted small">{prev ? 'No date changes.' : 'The first version of this plan.'}</p>}
            <button className="link small" onClick={() => setShowDiff(!showDiff)}>{showDiff ? 'Hide file changes' : 'Show file changes'}</button>
            {showDiff && (
              <pre className="diff">
                {diff.map((l, i) => <div key={i} className={l.kind}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>)}
              </pre>
            )}
            {!confirm ? (
              <div className="row gap">
                <button className="primary" disabled={sel === 0} onClick={() => setConfirm(true)}>Revert to this point</button>
                {rev.baseline ? (
                  <button onClick={async () => { await platform.setBaseline(path, rev.id, null); setRevs(await platform.history(path)); }}>Remove baseline</button>
                ) : naming === null ? (
                  <button title="A baseline is a version you compare later changes against" onClick={() => setNaming('')}>Mark as baseline</button>
                ) : (
                  <form className="row gap" onSubmit={async (e) => {
                    e.preventDefault();
                    await platform.setBaseline(path, rev.id, naming.trim() || 'Baseline');
                    setNaming(null);
                    setRevs(await platform.history(path));
                  }}>
                    <input autoFocus placeholder="e.g. Q4 committed plan" value={naming} onChange={(e) => setNaming(e.target.value)} aria-label="Baseline name" />
                    <button className="primary" type="submit">Save</button>
                  </form>
                )}
              </div>
            ) : (
              <div className="confirm">
                <p>Go back to the plan as it was after “{rev.message}”? This adds a new revision on top, so nothing is lost.</p>
                <div className="row gap">
                  <button className="primary" onClick={async () => {
                    await onRevert(rev.text, { author: 'you', source: 'revert', message: `Reverted to “${rev.message}”` });
                    setConfirm(false); setSel(0);
                  }}>Revert</button>
                  <button onClick={() => setConfirm(false)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      </div>
    </aside>
  );
}
