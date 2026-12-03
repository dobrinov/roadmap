import { uiPhaseColors } from './theme';
import { useEffect, useRef } from 'react';
import { type Doc } from '@gantt/core';
import type { ViewState } from './layout';
import { Icon } from './icons';

function Switch({ on }: { on: boolean }) {
  return <span className="switch" aria-hidden="true" data-on={on} />;
}

export type MoreItem = 'sep' | { icon: string; label: string; run: () => void; on?: boolean; keepOpen?: boolean };

/** The ⋯ menu in the top bar: what's used now and then (sharing, read only, what to show, history, customise). */
export function MoreMenu({ items, onClose }: { items: MoreItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-view-menu]')) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  return (
    <div className="menu more-menu" ref={ref} role="menu" aria-label="More">
      {items.map((it, i) => it === 'sep'
        ? <div key={`sep${i}`} className="menu-sep" />
        : (
          <button key={it.label} className="menu-item" role={it.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.on}
            onClick={() => { it.run(); if (!it.keepOpen) onClose(); }}>
            <Icon name={it.icon} size={15} />
            <span className="grow">{it.label}</span>
            {it.on !== undefined && <Switch on={it.on} />}
          </button>
        ))}
    </div>
  );
}

/** "What to show": phases on or off, finished work, dependency lines, a baseline, and the key. */
export function ViewMenu({ doc, view, onView, allDeps, onAllDeps, compare, onCompare, doneCount, onClose }: {
  doc: Doc; view: ViewState; onView: (v: ViewState) => void; allDeps: boolean; onAllDeps: (b: boolean) => void;
  /** Undefined hides the baseline row (the company view). */
  compare?: boolean; onCompare?: (b: boolean) => void; doneCount: number; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-view-menu]')) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  return (
    <div className="menu view-menu" ref={ref} role="dialog" aria-label="What to show">
      <div className="menu-h">Phases</div>
      {doc.phases.map((p) => {
        const off = !!view.hiddenPhases[p.id];
        const c = uiPhaseColors(p.color);
        return (
          <button key={p.id} className={`menu-item${off ? ' off' : ''}`} aria-pressed={!off} onClick={() => onView({ ...view, hiddenPhases: { ...view.hiddenPhases, [p.id]: !off } })}>
            {p.style === 'milestone' ? <span className="sw-ms" style={{ background: c.border, borderColor: c.border }} /> : <span className={`sw-bar ${p.style}`} style={{ background: c.fill, borderColor: c.border }} />}
            <span className="grow">{p.name}{p.required ? '' : <span className="faint"> · optional</span>}</span>
            <Icon name={off ? 'eyeOff' : 'eye'} size={14} />
          </button>
        );
      })}
      <div className="menu-sep" />
      <div className="menu-h">Show</div>
      <button className="menu-item" aria-pressed={!!view.showDone} onClick={() => onView({ ...view, showDone: !view.showDone })}>
        <span className="grow">Finished initiatives{doneCount ? ` (${doneCount})` : ''} <kbd className="kbd">D</kbd></span><Switch on={!!view.showDone} />
      </button>
      <button className="menu-item" aria-pressed={allDeps} onClick={() => onAllDeps(!allDeps)}>
        <span className="grow">Every dependency line</span><Switch on={allDeps} />
      </button>
      {onCompare && (
        <button className="menu-item" aria-pressed={!!compare} onClick={() => onCompare(!compare)}>
          <span className="grow">Compare with baseline</span><Switch on={!!compare} />
        </button>
      )}
      <div className="menu-sep" />
      <div className="menu-h">Key</div>
      <div className="key-grid">
        <span><span className="key-ms fixed" /> Agreed date</span>
        <span><span className="key-ms goal" /> Goal, may move</span>
        <span><span className="key-ms hollow" /> Tentative (?)</span>
        <span><span className="key-ms ready" /> When ready</span>
        <span><span className="key-bar dashed-end" /> Soft end (~)</span>
        <span><span className="key-late" /> Late</span>
        <span><span className="key-blocked" /> Blocked</span>
      </div>
    </div>
  );
}
