import { uiPhaseColors } from './theme';
import type { Doc } from '@gantt/core';
import type { ViewState } from './layout';
import { Icon } from './icons';

export function KeyBar({ doc, view, onView, allDeps, onAllDeps }: {
  doc: Doc; view: ViewState; onView: (v: ViewState) => void; allDeps: boolean; onAllDeps: (b: boolean) => void;
}) {
  return (
    <div className="keybar">
      {doc.phases.map((p) => {
        const c = uiPhaseColors(p.color);
        const off = !!view.hiddenPhases[p.id];
        return (
          <button key={p.id} className={`key-item${off ? ' off' : ''}`} aria-pressed={!off} title={off ? 'Show' : 'Hide'}
            onClick={() => onView({ ...view, hiddenPhases: { ...view.hiddenPhases, [p.id]: !off } })}>
            {p.style === 'milestone'
              ? <span className="key-ms" style={{ background: c.fill }} />
              : <span className={`key-bar ${p.style}`} style={{ background: p.style === 'hatched' ? `repeating-linear-gradient(135deg, ${c.fill} 0 3px, ${c.border}66 3px 5px)` : c.fill, borderColor: c.border }} />}
            {p.name}{p.required ? '' : <span className="faint"> · optional</span>}
          </button>
        );
      })}
      <span className="key-sep" />
      <span className="key-item static"><span className="key-ms fixed" /> Date agreed by all stakeholders</span>
      <span className="key-item static"><span className="key-ms goal" /> Goal, may move</span>
      <span className="key-item static"><span className="key-bar dashed-end" /> Soft end (~)</span>
      <span className="key-item static"><span className="key-ms hollow" /> Tentative (?)</span>
      {doc.freezes.length > 0 && <span className="key-item static"><span className="key-bar freeze" /> Release freeze</span>}
      <span className="grow" />
      <label className="key-item static"><input type="checkbox" checked={allDeps} onChange={(e) => onAllDeps(e.target.checked)} /> All dependency lines</label>
    </div>
  );
}

/** Finished initiatives are hidden by default; this brings them back (shortcut: D). Only shown when one is finished. */
export function DoneToggle({ view, hidden, onView }: {
  view: ViewState; hidden: number; onView: (v: ViewState) => void;
}) {
  if (!hidden) return null;
  const on = !!view.showDone;
  const what = `${hidden} finished initiative${hidden === 1 ? '' : 's'}`;
  return (
    <button className={`done-toggle${on ? ' on' : ''}`} aria-pressed={on} title={on ? `Hide ${what} (D)` : `Show ${what} (D)`}
      onClick={() => onView({ ...view, showDone: !on })}>
      <Icon name="check" size={13} strokeWidth={1.8} />
      {on ? 'Hide done' : `${hidden} done`}
    </button>
  );
}
