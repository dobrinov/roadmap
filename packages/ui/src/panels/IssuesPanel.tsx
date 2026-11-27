import { useState } from 'react';
import { type Doc, type Issue, countable, describeChanges, parse, setDone, shiftItem } from '@gantt/core';
import type { AgentOption, Platform, SaveMeta } from '../platform';
import { Icon } from '../icons';

export function IssuesPanel({ doc, issues, platform, path, text, onSelect, onApply, onClose }: {
  doc: Doc; issues: Issue[]; platform: Platform; path: string; text: string;
  onSelect: (itemId: string) => void; onApply: (text: string, meta: SaveMeta) => Promise<void>; onClose: () => void;
}) {
  const list = countable(issues);
  const notes = issues.filter((i) => i.severity === 'note');
  const [active, setActive] = useState<Issue | null>(null);
  const [busy, setBusy] = useState('');
  const [options, setOptions] = useState<AgentOption[] | null>(null);
  const [choice, setChoice] = useState(0);
  const [error, setError] = useState('');

  const findOptions = async (issue: Issue) => {
    setActive(issue);
    setOptions(null);
    setError('');
    setBusy('Working out options…');
    const res = await platform.askClaude({
      path, text, mode: 'options', focus: { issueId: issue.id, itemId: issue.itemId },
      instruction: `This plan has a problem: "${issue.title}". ${issue.detail} Propose realistic ways to fix it.`,
    }, setBusy);
    setBusy('');
    if (!res.ok || !res.options?.length) { setError(res.error ?? res.summary ?? 'No options came back.'); return; }
    setOptions(res.options);
    setChoice(Math.max(0, res.options.findIndex((o) => o.recommended)));
  };

  const dot = (s: Issue['severity']) => (s === 'error' ? 'var(--risk)' : s === 'warning' ? 'var(--watch)' : 'var(--faint)');

  if (active && (options || busy || error)) {
    const opt = options?.[choice];
    const changes = opt ? describeChanges(doc, parse(opt.text)) : [];
    return (
      <aside className="drawer" aria-label="Replan">
        <div className="drawer-head">
          <button className="link" onClick={() => { setActive(null); setOptions(null); }}><Icon name="left" size={12} /> Issues</button>
          <button className="icon-btn small" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
        </div>
        <h2>{active.title}</h2>
        {busy && <p className="muted shimmer">{busy}</p>}
        {error && <p className="error-text">{error}</p>}
        {options && (
          <>
            <div className="options" role="radiogroup" aria-label="Options">
              {options.map((o, i) => (
                <button key={i} role="radio" aria-checked={choice === i} className={`option${choice === i ? ' on' : ''}`} onClick={() => setChoice(i)}>
                  <span className="radio" />
                  <span className="option-body">
                    <span className="option-title">{o.title}{o.recommended && <span className="faint small"> · suggested</span>}</span>
                    <span className="option-outcome">{o.outcome}</span>
                    {choice === i && <span className="option-summary">{o.summary}</span>}
                  </span>
                </button>
              ))}
            </div>
            {changes.length > 0 && (
              <div className="changes">
                {changes.map((c, i) => (
                  <div key={i} className="change"><span>{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>
                ))}
              </div>
            )}
            <div className="drawer-foot">
              <button className="primary" onClick={async () => {
                await onApply(opt!.text, { author: 'claude', source: 'replan', message: `${opt!.title}: ${opt!.summary}` });
                setActive(null); setOptions(null);
              }}>Apply</button>
            </div>
          </>
        )}
      </aside>
    );
  }

  return (
    <aside className="drawer" aria-label="Issues">
      <div className="drawer-head">
        <h2>{list.length ? `${list.length} thing${list.length === 1 ? '' : 's'} don't add up` : 'Plan looks healthy'}</h2>
        <button className="icon-btn small" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
      </div>
      <div className="issue-list">
        {list.map((i) => (
          <div key={i.id} className="issue" title={i.detail}>
            <span className="dot" style={{ background: dot(i.severity) }} />
            <div className="issue-body">
              <button className="issue-title" onClick={() => i.itemId && onSelect(i.itemId)}>{i.title}</button>
              <span className="issue-detail">{i.detail}</span>
              <div className="issue-actions">
                {i.kind === 'stale' && i.itemId && (
                  <>
                    <button onClick={() => onApply(setDone(doc, i.itemId!, true), { author: 'you', source: 'issues', message: `Marked done: ${i.title.replace(/ is still open$/, '')}` })}>Mark done</button>
                    <button onClick={() => onApply(shiftItem(doc, i.itemId!, 0, 7).text, { author: 'you', source: 'issues', message: `Gave one more week: ${i.title.replace(/ is still open$/, '')}` })}>+1 week</button>
                  </>
                )}
                {i.kind !== 'diagnostic' && i.kind !== 'stale' && (
                  <button className="accent-link" onClick={() => findOptions(i)}><Icon name="sparkle" size={12} /> Find options</button>
                )}
              </div>
            </div>
          </div>
        ))}
        {notes.length > 0 && (
          <details className="notes">
            <summary>{notes.length} note{notes.length === 1 ? '' : 's'}</summary>
            {notes.map((n) => <p key={n.id} className="small muted">{n.title}</p>)}
          </details>
        )}
      </div>
    </aside>
  );
}
