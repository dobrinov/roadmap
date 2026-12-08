import { useEffect, useState } from 'react';
import {
  type Day, type Doc, type Issue, canSnooze, dayFromYMD, docToday, formatDay, formatShort, freezeOf, itemTitle, openBefore, setDoneWithBefore,
  setInitiativeSnoozed, setItemSnoozed, shiftItem, snoozeTarget, ymd,
} from '@gantt/core';
import type { AgentOption, Platform, SaveMeta } from '../platform';
import type { Proposal } from '../AskBar';
import { Icon } from '../icons';
import { healthOf } from '../health';

const GROUPS: Array<{ title: string; test: (i: Issue) => boolean }> = [
  { title: 'Needs attention', test: (i) => i.severity === 'error' },
  { title: 'Worth a look', test: (i) => i.severity === 'warning' },
  { title: 'Still open', test: (i) => i.severity === 'info' },
  { title: 'Notes', test: (i) => i.severity === 'note' },
  // Put aside until a day, with why: greyed out and not counted until then.
  { title: 'Snoozed', test: (i) => i.severity === 'snoozed' },
  // Accepted with a reason in the file: kept in sight, greyed out, and not counted.
  { title: 'Accepted', test: (i) => i.severity === 'accepted' },
];

/** How long a snooze lasts: the problem counts again on that day. */
/** The same date `n` months on (Jan 31 + 1 month is the last day of February). */
const monthsOn = (t: Day, n: number) => { const d = ymd(t); return Math.min(dayFromYMD(d.year, d.month0 + n, d.date), dayFromYMD(d.year, d.month0 + n + 1, 0)); };
const FOR: Array<{ label: string; until: (today: Day) => Day }> = [
  { label: '1 week', until: (t) => t + 7 },
  { label: '2 weeks', until: (t) => t + 14 },
  { label: '1 month', until: (t) => monthsOn(t, 1) },
  { label: '3 months', until: (t) => monthsOn(t, 3) },
];

/** Why and for how long: a snooze always says why, so whoever sees it greyed out knows what it's waiting for. */
function SnoozeForm({ today, onSnooze, onCancel }: { today: Day; onSnooze: (until: Day, reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [k, setK] = useState(1);
  const until = FOR[k]!.until(today);
  return (
    <form className="snooze-form" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onSnooze(until, reason.trim()); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why can't it be solved now?" aria-label="Why are you snoozing it?" />
      <div className="row gap">
        <select value={k} onChange={(e) => setK(Number(e.target.value))} aria-label="Snooze for">
          {FOR.map((f, i) => <option key={f.label} value={i}>For {f.label} (until {formatDay(f.until(today), today)})</option>)}
        </select>
        <button className="primary small" type="submit" disabled={!reason.trim()}>Snooze</button>
        <button className="small ghost" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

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
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const today = docToday(doc);

  /** Writes (or, with null, removes) the snooze on the line the problem belongs to: its phase's, or its initiative's heading. */
  const snooze = (i: Issue, z: { until: Day; reason: string } | null) => {
    const t = snoozeTarget(i);
    if (!t) return;
    setSnoozing(null);
    const text = 'itemId' in t ? setItemSnoozed(doc, t.itemId, z) : setInitiativeSnoozed(doc, t.initiativeId, z);
    const message = z ? `Snoozed until ${formatDay(z.until, today)}: ${i.title} (${z.reason})` : `Woke up: ${i.title}`;
    void onApply(text, { author: 'you', source: 'issues', message });
  };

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
  const snoozed = issues.filter((i) => i.severity === 'snoozed').length;

  return (
    <aside className="side" aria-label="Plan health">
      <div className="side-head"><h2>Plan health</h2><button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button></div>
      <div className="side-body">
        <p className="muted">
          {errors + warnings === 0
            ? 'Nothing to look at. Dependencies line up and every rule passes.'
            : `${errors ? `${errors} problem${errors === 1 ? '' : 's'}${warnings ? ' and ' : ''}` : ''}${warnings ? `${warnings} thing${warnings === 1 ? '' : 's'} worth a look` : ''}. Nothing changes until you apply a fix.`}
          {snoozed ? ` ${snoozed} snoozed, not counted until ${snoozed === 1 ? 'it wakes up' : 'they wake up'}.` : ''}
        </p>
        {GROUPS.map((g) => {
          const list = issues.filter(g.test);
          if (!list.length) return null;
          return (
            <div key={g.title} className="issue-group">
              <div className="group-h">{g.title}</div>
              {list.map((i) => (
                <div key={i.id} className={`issue-card ${i.severity === 'accepted' || i.severity === 'snoozed' ? 'quiet' : ''}`}>
                  <div className="issue-t"><span className={`dot ${i.severity}`} /><span>{i.title}</span></div>
                  <p className="muted small">{i.detail}</p>
                  <div className="row gap">
                    {i.itemId && <button className="small ghost" onClick={() => onSelect(i.itemId!)}>Show</button>}
                    {!i.itemId && i.initiativeId && <button className="small ghost" onClick={() => onSelect(`#${i.initiativeId}`)}>Show</button>}
                    {(i.kind === 'stale' || i.kind === 'overdue') && i.itemId && (
                      <>
                        <button className="small" onClick={() => onApply(setDoneWithBefore(doc, i.itemId!), { author: 'you', source: 'issues', message: `Marked done: ${i.title.replace(/ is (still open|\d+ days? late)$/, '')}` })}>
                          {openBefore(doc, i.itemId).length ? `Mark done, with ${openBefore(doc, i.itemId).length} before it` : 'Mark done'}
                        </button>
                        <button className="small" onClick={() => onApply(shiftItem(doc, i.itemId!, 0, 7).text, { author: 'you', source: 'issues', message: `Gave one more week: ${i.title.replace(/ is (still open|\d+ days? late)$/, '')}` })}>Give it a week</button>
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
                    {i.severity === 'snoozed' && <button className="small" onClick={() => snooze(i, null)}>Wake up now</button>}
                    {canSnooze(i) && (i.severity === 'error' || i.severity === 'warning' || i.severity === 'info') && (
                      <button className="small ghost" aria-expanded={snoozing === i.id} onClick={() => setSnoozing(snoozing === i.id ? null : i.id)}>Snooze</button>
                    )}
                    {connected && i.kind !== 'diagnostic' && i.kind !== 'stale' && i.severity !== 'note' && i.severity !== 'accepted' && i.severity !== 'snoozed' && (
                      <button className="small" aria-expanded={open === i.id} onClick={() => findOptions(i)}><Icon name="sparkle" size={12} /> {open === i.id && (options || busy) ? 'Hide options' : 'Find options'}</button>
                    )}
                  </div>
                  {snoozing === i.id && <SnoozeForm today={today} onSnooze={(until, reason) => snooze(i, { until, reason })} onCancel={() => setSnoozing(null)} />}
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
