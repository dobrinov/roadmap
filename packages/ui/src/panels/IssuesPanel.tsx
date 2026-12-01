import { useEffect, useState } from 'react';
import { type Doc, type Issue, formatShort, freezeOf, itemTitle, openBefore, setDoneWithBefore, shiftItem } from '@gantt/core';
import type { AgentOption, Platform, SaveMeta } from '../platform';
import type { Proposal } from '../AskBar';
import { Icon } from '../icons';
import { healthOf } from '../health';

const GROUPS: Array<{ title: string; test: (i: Issue) => boolean }> = [
  { title: 'Needs attention', test: (i) => i.severity === 'error' },
  { title: 'Worth a look', test: (i) => i.severity === 'warning' },
  { title: 'Still open', test: (i) => i.severity === 'info' },
  { title: 'Notes', test: (i) => i.severity === 'note' },
  // Accepted with a reason in the file: kept in sight, greyed out, and not counted.
  { title: 'Accepted', test: (i) => i.severity === 'accepted' },
];

/** Plan health, beside the chart: what doesn't add up, with ways to fix each problem. */
export function IssuesPanel({ doc, issues, platform, path, text, connected, focus, onSelect, onApply, onPropose, onCustomise, onClose }: {
  doc: Doc; issues: Issue[]; platform: Platform; path: string; text: string; connected: boolean;
  /** A problem to find options for straight away (from a phase's panel). */
  focus?: string | null;
  onSelect: (id: string) => void; onApply: (text: string, meta: SaveMeta) => Promise<void>;
  onPropose: (p: Proposal) => void; onCustomise: () => void; onClose: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [options, setOptions] = useState<AgentOption[] | null>(null);
  const [error, setError] = useState('');

  const findOptions = async (issue: Issue) => {
    if (open === issue.id && (options || busy)) { setOpen(null); return; }
    setOpen(issue.id);
    setOptions(null);
    setError('');
    if (!connected) return;
    setBusy('Working out options…');
    const res = await platform.askClaude({
      path, text, mode: 'options', focus: { issueId: issue.id, itemId: issue.itemId },
      instruction: `This plan has a problem: "${issue.title}". ${issue.detail} Propose realistic ways to fix it.`,
    }, setBusy);
    setBusy('');
    if (!res.ok || !res.options?.length) { setError(res.error ?? res.summary ?? 'No options came back.'); return; }
    setOptions([...res.options].sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended)));
  };

  useEffect(() => {
    const i = focus ? issues.find((x) => x.id === focus) : undefined;
    if (i) void findOptions(i);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const { errors, warnings } = healthOf(issues);

  return (
    <aside className="side" aria-label="Plan health">
      <div className="side-head"><h2>Plan health</h2><button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button></div>
      <div className="side-body">
        <p className="muted">
          {errors + warnings === 0
            ? 'Nothing to look at. Dependencies line up and every rule passes.'
            : `${errors ? `${errors} problem${errors === 1 ? '' : 's'}${warnings ? ' and ' : ''}` : ''}${warnings ? `${warnings} thing${warnings === 1 ? '' : 's'} worth a look` : ''}. Nothing changes until you apply a fix.`}
        </p>
        {GROUPS.map((g) => {
          const list = issues.filter(g.test);
          if (!list.length) return null;
          return (
            <div key={g.title} className="issue-group">
              <div className="group-h">{g.title}</div>
              {list.map((i) => (
                <div key={i.id} className={`issue-card ${i.severity === 'accepted' ? 'accepted' : ''}`}>
                  <div className="issue-t"><span className={`dot ${i.severity}`} /><span>{i.title}</span></div>
                  <p className="muted small">{i.detail}</p>
                  <div className="row gap">
                    {i.itemId && <button className="small ghost" onClick={() => onSelect(i.itemId!)}>Show</button>}
                    {!i.itemId && i.initiativeId && <button className="small ghost" onClick={() => onSelect(`#${i.initiativeId}`)}>Show</button>}
                    {i.kind === 'stale' && i.itemId && (
                      <>
                        <button className="small" onClick={() => onApply(setDoneWithBefore(doc, i.itemId!), { author: 'you', source: 'issues', message: `Marked done: ${i.title.replace(/ is still open$/, '')}` })}>
                          {openBefore(doc, i.itemId).length ? `Mark done, with ${openBefore(doc, i.itemId).length} before it` : 'Mark done'}
                        </button>
                        <button className="small" onClick={() => onApply(shiftItem(doc, i.itemId!, 0, 7).text, { author: 'you', source: 'issues', message: `Gave one more week: ${i.title.replace(/ is still open$/, '')}` })}>Give it a week</button>
                      </>
                    )}
                    {i.kind === 'freeze' && i.severity !== 'accepted' && i.itemId && (() => {
                      // Straight out of the freeze: the day after it ends (work that waits on it moves along).
                      const it = doc.itemById.get(i.itemId!);
                      const f = it && freezeOf(doc, it);
                      if (!it || !f) return null;
                      return (
                        <button className="small" onClick={() => onApply(shiftItem(doc, it.id, f.end + 1 - it.start).text, { author: 'you', source: 'issues', message: `Moved ${itemTitle(doc, it)} out of the ${f.name}` })}>
                          Move to {formatShort(f.end + 1)}
                        </button>
                      );
                    })()}
                    {connected && i.kind !== 'diagnostic' && i.kind !== 'stale' && i.severity !== 'note' && i.severity !== 'accepted' && (
                      <button className="small" aria-expanded={open === i.id} onClick={() => findOptions(i)}><Icon name="sparkle" size={12} /> {open === i.id && (options || busy) ? 'Hide options' : 'Find options'}</button>
                    )}
                  </div>
                  {open === i.id && (
                    <div className="opts-list">
                      {busy && <p className="muted small shimmer">{busy}</p>}
                      {error && <p className="error-text small">{error}</p>}
                      {options?.map((o, k) => (
                        <button key={k} className="opt" onClick={() => onPropose({ title: o.title, summary: `${o.outcome}. ${o.summary}`, text: o.text, author: 'claude', source: 'replan' })}>
                          <b>{o.title}{o.recommended && <span className="tag rec">Suggested</span>}</b>
                          <small>{o.outcome} · {o.summary}</small>
                        </button>
                      ))}
                      {options && <p className="faint small">Pick one to see it on the chart before applying it.</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        })}
        <p className="faint small">Checks come from your rules. <button className="link small" onClick={onCustomise}>Change them in Customise › Rules</button></p>
      </div>
    </aside>
  );
}
