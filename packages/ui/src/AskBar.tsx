import { useMemo, useState } from 'react';
import { type Doc, compactDiff, computeIssues, countable, describeChanges, diffLines, docToday, itemTitle, parse } from '@gantt/core';
import type { Platform } from './platform';
import { Icon } from './icons';

/** A change waiting for Apply or Discard: from Claude (a comment or a replan option). */
export interface Proposal {
  title: string;
  summary?: string;
  text: string;
  author: 'claude' | 'you';
  source: string;
  /** What the person asked, when it came from the ask bar. */
  question?: string;
}

/** Things to try, based on what's selected and what's going on in the plan. */
function suggestionsFor(doc: Doc, selected: string | null): string[] {
  const it = selected && !selected.startsWith('#') && !selected.startsWith('@') ? doc.itemById.get(selected) : undefined;
  if (it) {
    const name = it.label ?? doc.phaseById.get(it.phase)?.name ?? 'It';
    return [`${name} needs 2 more weeks`, `${name} is done`, 'Bring it in by a week'];
  }
  const out: string[] = [];
  const today = docToday(doc);
  const late = doc.items.find((x) => !x.done && x.end < today && doc.phaseById.get(x.phase)?.anywhere);
  if (late) out.push(`${late.by ?? itemTitle(doc, late)} needs 3 more weeks`);
  const blocked = doc.initiatives.find((i) => i.blocked && !i.maybe);
  if (blocked) out.push(`${blocked.title} is unblocked`);
  const stale = doc.items.find((x) => !x.done && x.end < today && x !== late);
  if (stale) out.push(`${itemTitle(doc, stale)} is done`);
  if (out.length < 3) out.push('Add a two-week beta before each launch');
  return out.slice(0, 3);
}

export function AskBar({ doc, platform, path, text, selected, proposal, connected, onProposal, onApply, onDiscard, onConnect }: {
  doc: Doc; platform: Platform; path: string; text: string; selected: string | null; proposal: Proposal | null; connected: boolean;
  onProposal: (p: Proposal) => void; onApply: () => void; onDiscard: () => void; onConnect: () => void;
}) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [reply, setReply] = useState<{ text: string; error?: boolean } | null>(null);
  const [showDiff, setShowDiff] = useState(false);

  const target = selected?.startsWith('#') ? doc.initiatives.find((i) => i.id === selected.slice(1)) : undefined;
  const item = selected && !selected.startsWith('#') && !selected.startsWith('@') ? doc.itemById.get(selected) : undefined;
  const placeholder = item ? `What changed with ${itemTitle(doc, item)}?` : target ? `What changed with ${target.title}?` : 'Tell Claude what changed, e.g. “Apple needs 3 more weeks”';
  const suggestions = useMemo(() => suggestionsFor(doc, selected), [doc, selected]);

  const send = async (instruction: string) => {
    const q = instruction.trim();
    if (!q || busy) return;
    if (!connected) { setReply({ text: 'Connect Claude first, in Customise › Claude.', error: true }); return; }
    setMsg('');
    setReply(null);
    setBusy('Reading the plan…');
    try {
      const res = await platform.askClaude({
        path, text, instruction: q, mode: 'edit',
        focus: item ? { itemId: item.id } : target ? { initiativeId: target.id } : undefined,
      }, setBusy);
      if (res.ok && res.text && res.text !== text) {
        setShowDiff(false);
        onProposal({ title: res.summary || 'Claude’s change', text: res.text, author: 'claude', source: 'comment', question: q });
      } else setReply({ text: res.ok ? res.summary || 'Nothing needed to change.' : res.error ?? 'Something went wrong.', error: !res.ok });
    } catch (e) {
      setReply({ text: (e as Error).message, error: true });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="ask">
      {busy && (
        <div className="reply">
          <div className="reply-head"><Icon name="sparkle" size={14} /> <span className="shimmer">{busy}</span><span className="grow" />
            <button className="link small" onClick={() => platform.cancelClaude()}>Stop</button></div>
        </div>
      )}
      {!busy && reply && (
        <div className="reply">
          <div className="reply-head"><Icon name="sparkle" size={14} /><span className={reply.error ? 'error-text' : ''}>{reply.text}</span><span className="grow" />
            {reply.error && !connected && <button className="small" onClick={onConnect}>Connect Claude</button>}
            <button className="icon-btn close-btn" aria-label="Close" onClick={() => setReply(null)}><Icon name="close" size={14} strokeWidth={1.75} /></button></div>
        </div>
      )}
      {!busy && proposal && <ProposalCard doc={doc} text={text} proposal={proposal} showDiff={showDiff} onDiff={() => setShowDiff(!showDiff)} onApply={onApply} onDiscard={onDiscard} />}
      {!busy && !proposal && !reply && (
        <div className="sugg">
          {suggestions.map((s) => <button key={s} className="sugg-chip" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => send(s)}>{s}</button>)}
        </div>
      )}
      <form className="askbar" onSubmit={(e) => { e.preventDefault(); void send(msg); }}>
        <Icon name="sparkle" size={16} />
        <input id="ask-input" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={placeholder} aria-label="Ask Claude to change the plan" disabled={!!busy} autoComplete="off" />
        <kbd className="kbd">/</kbd>
        <button className="send" type="submit" aria-label="Send" disabled={!msg.trim() || !!busy}><Icon name="send" size={15} strokeWidth={1.8} /></button>
      </form>
    </div>
  );
}

function ProposalCard({ doc, text, proposal, showDiff, onDiff, onApply, onDiscard }: {
  doc: Doc; text: string; proposal: Proposal; showDiff: boolean; onDiff: () => void; onApply: () => void; onDiscard: () => void;
}) {
  const { changes, created, fixed, diff } = useMemo(() => {
    const after = parse(proposal.text);
    const before = countable(computeIssues(doc));
    const next = countable(computeIssues(after));
    const was = new Set(before.map((i) => i.id));
    const now = new Set(next.map((i) => i.id));
    return {
      changes: describeChanges(doc, after),
      created: next.filter((i) => !was.has(i.id) && i.severity !== 'info'),
      fixed: before.filter((i) => !now.has(i.id) && i.severity !== 'info'),
      diff: compactDiff(diffLines(text, proposal.text)),
    };
  }, [doc, text, proposal.text]);
  return (
    <div className="reply proposal" role="region" aria-label="Suggested change">
      <div className="reply-head"><Icon name="sparkle" size={14} /><b>{proposal.title}</b></div>
      {proposal.summary && <p className="muted small">{proposal.summary}</p>}
      {proposal.question && <p className="faint small">“{proposal.question}”</p>}
      {changes.length > 0 ? (
        <div className="changes">
          {changes.slice(0, 8).map((c, i) => <div key={i} className="change"><span>{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>)}
          {changes.length > 8 && <p className="faint small">and {changes.length - 8} more</p>}
        </div>
      ) : <p className="muted small">No dates change.</p>}
      {changes.length > 1 && <p className="faint small">Dashed outlines on the chart show where things would move.</p>}
      {created.map((i) => <div key={i.id} className="note-line risk"><b>New problem:</b> {i.title}</div>)}
      {fixed.map((i) => <div key={i.id} className="note-line ok"><b>Fixes:</b> {i.title}</div>)}
      {showDiff && (
        <pre className="diff">{diff.map((l, i) => <div key={i} className={l.kind}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>)}</pre>
      )}
      <div className="row gap">
        <button className="link small" onClick={onDiff}>{showDiff ? 'Hide' : 'Show'} the file change</button>
        <span className="grow" />
        <button className="small" onClick={onDiscard}>Discard</button>
        <button className="primary small" onClick={onApply}>Apply</button>
      </div>
    </div>
  );
}
