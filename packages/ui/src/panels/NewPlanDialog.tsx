import { uiPhaseColors } from '../theme';
import { useState } from 'react';
import { type Brand, type ProcessTemplate, PROCESS_TEMPLATES, newPlanText, parse, slugify } from '@gantt/core';
import type { PlanFile, Platform } from '../platform';
import { Icon } from '../icons';

/** Which way of working fits what they described, and why. */
export function recommendProcess(description: string): { id: string; why: string } {
  const t = description.toLowerCase();
  if (/\b(rollout|roll out|migrat|retire|design)\b/.test(t)) return { id: 'design-build-rollout', why: 'You describe design and a rollout, so they get their own phases.' };
  if (/\b(discovery|spike|prototype|experiment|research)\b/.test(t)) return { id: 'discovery-spike-ship', why: 'You describe learning before shipping.' };
  return { id: 'spike-build-beta-ga', why: 'Most product teams start here: learn, build, try it with a few customers, launch.' };
}

function guessName(description: string): string {
  if (!description) return '';
  const head = description.split(':')[0]!.trim();
  if (description.includes(':') && head.length <= 40) return head;
  return description.split(/[,.;]/)[0]!.split(/\s+/).slice(0, 4).join(' ');
}

const MONTH_CHOICES = [3, 6, 12];

/**
 * A new plan in two short steps, both with recommended answers already picked: the basics, then how the team ships.
 * With a description and Claude connected, Claude drafts the visions, initiatives and phases before the file is saved.
 */
export function NewPlanDialog({ platform, brand, description = '', connected, onClose, onCreated }: {
  platform: Platform; brand?: Brand; description?: string; connected: boolean; onClose: () => void;
  /** `draft` is set when Claude drafted the plan: the empty plan it started from, so the draft can be undone. */
  onCreated: (f: PlanFile, draft?: { template: string }) => void;
}) {
  const rec = recommendProcess(description);
  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState(guessName(description));
  const [months, setMonths] = useState(6);
  const [tpl, setTpl] = useState(rec.id);
  const [phases, setPhases] = useState(PROCESS_TEMPLATES.find((t) => t.id === rec.id)!.phases.map((p) => ({ ...p })));
  const [adjust, setAdjust] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const template = PROCESS_TEMPLATES.find((t) => t.id === tpl)!;
  const drafting = !!description && connected;

  const pick = (t: ProcessTemplate) => { setTpl(t.id); setPhases(t.phases.map((p) => ({ ...p }))); };

  const create = async (useDraft = drafting) => {
    const name = title.trim() || 'Untitled plan';
    let text = newPlanText({ title: name, process: { ...template, phases }, months, brandName: brand?.name });
    if (parse(text).diagnostics.length) { setError('Something is off with the phases; check their names.'); return; }
    const empty = text;
    if (description && !useDraft) text = text.replace(/\n# /, `\n// What this plan is for: ${description.replace(/\n/g, ' ')}\n\n# `);
    if (useDraft) {
      setError('');
      setBusy('Reading your note…');
      const res = await platform.askClaude({
        path: `${slugify(name)}.roadmap`, text, mode: 'edit',
        instruction: `This is a brand-new, empty plan. Draft it from the person's description below. Replace the placeholder vision and initiative with real ones: one or more visions (# headings) for the goals, and an initiative (## heading) for each piece of work they mention. Give each initiative phases from the plan's process, starting no earlier than today, in a sensible order with realistic lengths, linked with ids and \`after\`. Use an external wait (\`by …\`) for anything they say depends on someone else, such as a review or an approval. Put a date they mention on the matching launch, and only mark it \`fixed\` if they say it is agreed. Anything they're unsure about goes under a "# Undecided" vision as \`## Title maybe\`. Keep the header lines as they are.\n\nDescription: "${description}"`,
      }, setBusy);
      setBusy('');
      if (!res.ok || !res.text) { setError(res.error ?? res.summary ?? 'Claude couldn’t draft it.'); return; }
      text = res.text;
    }
    const f = await platform.createFile(`${slugify(name)}.roadmap`, text);
    if (f) { onCreated(f, useDraft ? { template: empty } : undefined); onClose(); }
  };

  if (busy) {
    return (
      <div className="modal-backdrop">
        <div className="modal" role="dialog" aria-label="Drafting">
          <div className="modal-head"><h2><Icon name="sparkle" size={16} /> Drafting {title.trim() || 'your plan'}</h2></div>
          <p className="muted shimmer">{busy}</p>
          <p className="faint small">Claude writes the plan as plain text, using your process. You’ll see it on the chart and can change anything before you keep it.</p>
          <div className="modal-foot"><button onClick={() => { platform.cancelClaude(); setBusy(''); }}>Stop</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="New plan">
        <div className="modal-head">
          <h2>{step === 1 ? (description ? 'Set up your plan' : 'New plan') : 'How does your team ship?'}</h2>
          <span className="faint small">Step {step} of 2</span>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>
        {step === 1 ? (
          <>
            {description && <div className="callout note"><b>From your note</b><span>{description}</span></div>}
            <label className="field"><span>Name</span>
              <input autoFocus value={title} placeholder="e.g. Payments H1" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />
            </label>
            <div className="field"><span>How far ahead?</span>
              <div className="segmented self-start">
                {MONTH_CHOICES.map((m) => <button key={m} aria-pressed={months === m} onClick={() => setMonths(m)}>{m} months{m === 6 ? <span className="rec-dot"> · Recommended</span> : null}</button>)}
              </div>
              <span className="faint small">Starts this month. The chart grows if work runs past the end.</span>
            </div>
            <p className="faint small">Process: <b>{template.name}</b>{tpl === rec.id ? ' (recommended)' : ''}. Quarters follow the calendar year. Change either later in Customise.</p>
          </>
        ) : (
          <>
            <div className="presets" role="radiogroup">
              {PROCESS_TEMPLATES.map((t) => (
                <button key={t.id} className="preset" role="radio" aria-checked={tpl === t.id} onClick={() => pick(t)}>
                  <span className="radio" />
                  <span className="grow"><span className="pn">{t.name}</span>{t.id === rec.id && <span className="tag rec">Recommended</span>}{t.id === rec.id && <small>{rec.why}</small>}</span>
                  <span className="swatches">
                    {t.phases.filter((p) => !p.anywhere).map((p) => {
                      const c = uiPhaseColors(p.color);
                      return <span key={p.id} className={p.style === 'milestone' ? 'sw-ms' : 'sw-bar'} style={{ background: p.style === 'milestone' ? c.border : c.fill, borderColor: c.border }} />;
                    })}
                  </span>
                </button>
              ))}
            </div>
            <button className="link small self-start" aria-expanded={adjust} onClick={() => setAdjust(!adjust)}><Icon name="chevron" size={10} style={{ transform: adjust ? 'rotate(90deg)' : undefined }} /> Adjust the phases</button>
            {adjust && (
              <div className="phase-list">
                {phases.map((p, i) => {
                  const c = uiPhaseColors(p.color);
                  return (
                    <div key={p.id} className="phase-row">
                      <span className={p.style === 'milestone' ? 'sw-ms' : 'sw-bar'} style={{ background: p.style === 'milestone' ? c.border : c.fill, borderColor: c.border }} />
                      <input value={p.name} aria-label="Phase name" onChange={(e) => setPhases(phases.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)))} />
                      <button className="mini-toggle" aria-pressed={p.required} onClick={() => setPhases(phases.map((q, j) => (j === i ? { ...q, required: !q.required } : q)))}>{p.required ? 'Required' : 'Optional'}</button>
                    </div>
                  );
                })}
                <span className="faint small">Required phases are checked on every initiative. Colours, styles and new phases are in Customise › Process.</span>
              </div>
            )}
          </>
        )}
        {error && (
          <div className="callout risk"><span>{error}</span>
            {drafting && <div><button className="small" onClick={() => void create(false)}>Create it without a draft</button></div>}
          </div>
        )}
        <div className="modal-foot">
          {step === 1 ? <button className="ghost" onClick={onClose}>Cancel</button> : <button className="ghost" onClick={() => setStep(1)}>Back</button>}
          <span className="grow" />
          {step === 1 && <button onClick={() => setStep(2)}>Choose how you ship</button>}
          <button className="primary" onClick={() => void create()}>{drafting ? <><Icon name="sparkle" size={13} /> {step === 1 ? 'Draft with these settings' : 'Draft the plan'}</> : step === 1 ? 'Create with these settings' : 'Create plan'}</button>
        </div>
      </div>
    </div>
  );
}
