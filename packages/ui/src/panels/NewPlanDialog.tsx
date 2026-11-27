import { useState } from 'react';
import { type Brand, PROCESS_TEMPLATES, type ProcessTemplate, newPlanText, parse, phaseColors, slugify } from '@gantt/core';
import type { PlanFile, Platform } from '../platform';
import { Icon } from '../icons';

export function NewPlanDialog({ platform, brand, onClose, onCreated }: {
  platform: Platform; brand?: Brand; onClose: () => void; onCreated: (f: PlanFile) => void;
}) {
  const [title, setTitle] = useState('');
  const [tpl, setTpl] = useState(PROCESS_TEMPLATES[0]!.id);
  const [phases, setPhases] = useState(PROCESS_TEMPLATES[0]!.phases.map((p) => ({ ...p })));
  const [months, setMonths] = useState(6);
  const [error, setError] = useState('');

  const pick = (t: ProcessTemplate) => { setTpl(t.id); setPhases(t.phases.map((p) => ({ ...p }))); };
  const template = PROCESS_TEMPLATES.find((t) => t.id === tpl)!;

  const create = async () => {
    const name = title.trim() || 'Untitled plan';
    const text = newPlanText({ title: name, process: { ...template, phases }, months, brandName: brand?.name });
    if (parse(text).diagnostics.length) { setError('Something is off with the phases; check their names.'); return; }
    const f = await platform.createFile(`${slugify(name)}.plan`, text);
    if (f) { onCreated(f); onClose(); }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="New plan">
        <div className="modal-head">
          <h2>New plan</h2>
          <button className="icon-btn small" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
        </div>
        <label className="field"><span>Name</span>
          <input autoFocus value={title} placeholder="e.g. Payments roadmap — H1" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="field"><span>How does your team ship?</span>
          <div className="templates" role="radiogroup">
            {PROCESS_TEMPLATES.map((t) => (
              <button key={t.id} role="radio" aria-checked={tpl === t.id} className={`template${tpl === t.id ? ' on' : ''}`} onClick={() => pick(t)}>
                <span className="radio" />
                <span className="grow">{t.name}</span>
                <span className="swatches">
                  {t.phases.filter((p) => !p.anywhere).map((p) => {
                    const c = phaseColors(p.color);
                    return <span key={p.id} className={p.style === 'milestone' ? 'sw-ms' : 'sw-bar'} style={{ background: c.fill, borderColor: c.border }} />;
                  })}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="field"><span>Phases <span className="faint">· required phases are checked, optional ones can be skipped</span></span>
          <div className="phase-list">
            {phases.map((p, i) => {
              const c = phaseColors(p.color);
              return (
                <div key={p.id} className="phase-row">
                  <span className={p.style === 'milestone' ? 'sw-ms' : 'sw-bar'} style={{ background: c.fill, borderColor: c.border }} />
                  <input value={p.name} aria-label="Phase name" onChange={(e) => setPhases(phases.map((q, j) => (j === i ? { ...q, name: e.target.value, id: q.id } : q)))} />
                  <button className={`req${p.required ? ' on' : ''}`} onClick={() => setPhases(phases.map((q, j) => (j === i ? { ...q, required: !q.required } : q)))}>
                    {p.required ? 'Required' : 'Optional'}
                  </button>
                </div>
              );
            })}
          </div>
          <span className="faint small">Need different phases? You can change them later in the file, or ask Claude.</span>
        </div>
        <label className="field"><span>Months to show</span>
          <select value={months} onChange={(e) => setMonths(+e.target.value)}>
            {[3, 6, 9, 12, 18].map((m) => <option key={m} value={m}>{m} months from this month</option>)}
          </select>
        </label>
        {error && <p className="error-text">{error}</p>}
        <div className="modal-foot">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={create}>Create plan</button>
        </div>
      </div>
    </div>
  );
}
