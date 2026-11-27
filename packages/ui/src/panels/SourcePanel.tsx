import { useEffect, useRef, useState } from 'react';
import { type Diagnostic, parse } from '@gantt/core';
import { Icon } from '../icons';

/** The plan file itself. Power users can edit it directly. */
export function SourcePanel({ text, selectedLine, onSave, onClose, check = (t) => parse(t).diagnostics, title = 'Plan file' }: {
  text: string; check?: (text: string) => Diagnostic[]; title?: string; selectedLine?: number; onSave: (text: string) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const dirty = draft !== text;
  useEffect(() => { if (!dirty) setDraft(text); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = ref.current;
    if (!el || selectedLine === undefined) return;
    const lines = draft.split('\n');
    const start = lines.slice(0, selectedLine).join('\n').length + (selectedLine ? 1 : 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[selectedLine]?.length ?? 0));
    el.scrollTop = Math.max(0, selectedLine * 20 - 120);
  }, [selectedLine]); // eslint-disable-line react-hooks/exhaustive-deps

  const problems = check(dirty ? draft : text);
  return (
    <aside className="drawer wide source" aria-label={title}>
      <div className="drawer-head">
        <h2>{title}</h2>
        <button className="icon-btn small" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
      </div>
      <textarea ref={ref} className="source-text" spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Plan file text"
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (dirty) onSave(draft); } }} />
      {problems.length > 0 && (
        <div className="problems">
          {problems.slice(0, 5).map((p, i) => <p key={i} className="small" style={{ color: p.severity === 'error' ? 'var(--risk)' : 'var(--watch)' }}>Line {p.line + 1}: {p.message}</p>)}
        </div>
      )}
      <div className="drawer-foot">
        <span className="faint small">{dirty ? 'Unsaved changes' : 'Saved'}</span>
        <div className="row gap">
          {dirty && <button onClick={() => setDraft(text)}>Discard</button>}
          <button className="primary" disabled={!dirty} onClick={() => onSave(draft)}>Save</button>
        </div>
      </div>
    </aside>
  );
}
