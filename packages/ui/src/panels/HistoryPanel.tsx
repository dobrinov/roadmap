import { type ReactNode, useEffect, useState } from 'react';
import { compactDiff, describeChanges, diffLines, parse } from '@gantt/core';
import type { Platform, Revision, SaveMeta } from '../platform';
import { Icon } from '../icons';

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", "Mon, Nov 23". */
function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

/** Who made a change, when it wasn't you. */
function who(r: Revision): string | null {
  if (r.author === 'claude') return r.by ? `Claude, for ${r.by}` : 'Claude';
  if (r.by) return r.by;
  if (r.source === 'file') return 'Edited elsewhere';
  return null;
}

/**
 * Every version of the plan, newest first and grouped by day. Click one to see what changed and to go back to it.
 * The date log (changes you chose to log) is on its own tab.
 */
export function HistoryPanel({ platform, path, current, onRevert, onClose, compare, onCompare, dateLog }: {
  platform: Platform; path: string; current: string; onRevert: (text: string, meta: SaveMeta) => Promise<void>; onClose: () => void;
  /** The log of date changes, shown on its own tab. */
  dateLog?: ReactNode;
  /** Whether the chart shows where things were at the baseline. */
  compare?: boolean; onCompare?: (on: boolean) => void;
}) {
  const [revs, setRevs] = useState<Revision[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'dates'>('all');

  useEffect(() => { platform.history(path).then((r) => setRevs(r)); }, [platform, path, current]);

  const toggle = (id: string) => { setOpen(open === id ? null : id); setShowDiff(false); setConfirm(false); setNaming(null); };
  const baseline = revs.find((r) => r.baseline);

  const days: Array<{ label: string; revs: Array<{ r: Revision; i: number }> }> = [];
  revs.forEach((r, i) => {
    const label = dayLabel(r.at);
    const last = days[days.length - 1];
    if (last?.label === label) last.revs.push({ r, i });
    else days.push({ label, revs: [{ r, i }] });
  });

  const detail = (r: Revision, i: number) => {
    const prev = revs[i + 1];
    const changes = prev ? describeChanges(parse(prev.text), parse(r.text)) : [];
    const diff = compactDiff(diffLines(prev?.text ?? '', r.text));
    return (
      <div className="h-detail">
        {changes.length > 0 && (
          <ul className="h-changes">
            {changes.map((c, k) => <li key={k}><span>{c.what}</span> <s>{c.from}</s> → <b>{c.to}</b></li>)}
          </ul>
        )}
        {!prev && <p className="h-note">The first version of this plan.</p>}
        {showDiff && (
          <pre className="diff">
            {diff.map((l, k) => <div key={k} className={l.kind}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>)}
          </pre>
        )}
        {confirm ? (
          <div className="h-confirm">
            <span>Go back to this version? It’s added as a new change, so nothing is lost.</span>
            <button className="link strong" onClick={async () => {
              await onRevert(r.text, { author: 'you', source: 'revert', message: `Went back to “${r.message}”` });
              setConfirm(false); setOpen(null);
            }}>Go back</button>
            <button className="link" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        ) : naming !== null ? (
          <form className="h-confirm" onSubmit={async (e) => {
            e.preventDefault();
            await platform.setBaseline(path, r.id, naming.trim() || 'Baseline');
            setNaming(null);
            setRevs(await platform.history(path));
          }}>
            <input autoFocus placeholder="Baseline name, e.g. Q4 plan" value={naming} onChange={(e) => setNaming(e.target.value)} aria-label="Baseline name" />
            <button className="link strong" type="submit">Save</button>
            <button className="link" type="button" onClick={() => setNaming(null)}>Cancel</button>
          </form>
        ) : (
          <div className="h-actions">
            <button className="link" onClick={() => setShowDiff(!showDiff)}>{showDiff ? 'Hide file changes' : 'File changes'}</button>
            {i > 0 && <button className="link" onClick={() => setConfirm(true)}>Go back to this</button>}
            {r.baseline
              ? <button className="link" onClick={async () => { await platform.setBaseline(path, r.id, null); setRevs(await platform.history(path)); }}>Remove baseline</button>
              : <button className="link" title="A version to compare later changes against" onClick={() => setNaming('')}>Mark as baseline</button>}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="side" aria-label="History">
      <div className="side-head">
        <h2>History</h2>
        <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
      </div>
      {dateLog && (
        <div className="h-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>Changes</button>
          <button role="tab" aria-selected={tab === 'dates'} onClick={() => setTab('dates')}>Date log</button>
        </div>
      )}
      <div className="side-body">
        {tab === 'dates' && dateLog ? dateLog : <>
          {revs.length === 0 && <p className="faint small">No changes yet.</p>}
          {onCompare && baseline && (
            <label className="h-compare">
              <input type="checkbox" checked={!!compare} onChange={(e) => onCompare(e.target.checked)} />
              Compare with “{baseline.baseline}”
            </label>
          )}
          {days.map((d) => (
            <section key={d.label} className="h-day">
              <h3>{d.label}</h3>
              <ol>
                {d.revs.map(({ r, i }) => (
                  <li key={r.id} className={open === r.id ? 'open' : undefined}>
                    <button className="h-rev" aria-expanded={open === r.id} onClick={() => toggle(r.id)}>
                      <span className="h-msg">
                        {r.message}
                        {r.baseline && <span className="h-baseline"><Icon name="star" size={11} /> {r.baseline}</span>}
                      </span>
                      <span className="h-time">{[i < revs.length - 1 ? who(r) : null, time(r.at)].filter(Boolean).join(' · ')}</span>
                    </button>
                    {open === r.id && detail(r, i)}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </>}
      </div>
    </aside>
  );
}
