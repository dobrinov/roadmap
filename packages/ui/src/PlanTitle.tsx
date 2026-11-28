import { useState } from 'react';

/** The plan's name in the top bar; click it to rename the plan. */
export function PlanTitle({ title, editable, onRename }: { title: string; editable: boolean; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!editable) return <span className="plan-name">{title}</span>;
  if (draft === null) {
    return <button className="plan-name plan-name-btn" title="Rename the plan" onClick={() => setDraft(title)}>{title}</button>;
  }
  const done = () => {
    const next = draft.trim();
    setDraft(null);
    if (next && next !== title) onRename(next);
  };
  return (
    <input className="plan-name plan-name-input" autoFocus value={draft} aria-label="Plan name" size={Math.max(8, draft.length + 1)}
      onChange={(e) => setDraft(e.target.value)} onBlur={done} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }} />
  );
}
