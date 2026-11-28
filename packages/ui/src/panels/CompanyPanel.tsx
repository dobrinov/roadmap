import { type Company, type Issue, type TeamRef, countable, splitCompanyId } from '@gantt/core';
import { Icon } from '../icons';

/** Company view drawer: what needs attention across teams, and which team plans are included. */
export function CompanyPanel({ company, issues, teams, onSelect, onOpenTeam, onAddTeams, onRemoveTeam, onClose }: {
  company: Company;
  issues: Issue[];
  teams: Array<{ ref: TeamRef; name: string; loaded: boolean; error?: string }>;
  onSelect: (id: string) => void;
  onOpenTeam: (teamId: string, initiativeId?: string) => void;
  onAddTeams: () => void;
  onRemoveTeam: (ref: TeamRef) => void;
  onClose: () => void;
}) {
  const list = countable(issues).filter((i) => i.severity === 'error' || i.severity === 'warning');
  const name = (id: string) => teams.find((t) => t.ref.id === id)?.name ?? id;
  const dot = (s: Issue['severity']) => (s === 'error' ? 'var(--risk)' : 'var(--watch)');
  const total = list.length + company.problems.length;

  return (
    <aside className="drawer" aria-label="Teams">
      <div className="drawer-head">
        <h2>{total ? `${total} thing${total === 1 ? '' : 's'} need${total === 1 ? 's' : ''} attention` : 'Every team is on track'}</h2>
        <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
      </div>

      <div className="issue-list">
        {company.problems.map((p, i) => (
          <div key={`p${i}`} className="issue">
            <span className="dot" style={{ background: 'var(--risk)' }} />
            <div className="issue-body"><span className="issue-detail problem">{p.message}</span></div>
          </div>
        ))}
        {list.map((i) => {
          const sp = i.itemId ? splitCompanyId(i.itemId) : null;
          const origin = i.initiativeId ? company.initiativeOrigin.get(i.initiativeId) : undefined;
          return (
            <div key={i.id} className="issue" title={i.detail}>
              <span className="dot" style={{ background: dot(i.severity) }} />
              <div className="issue-body">
                <button className="issue-title" onClick={() => i.itemId && onSelect(i.itemId)}>{i.title}</button>
                <span className="issue-detail">{sp ? `${name(sp.team)} · ` : ''}{i.detail}</span>
                {sp && (
                  <div className="issue-actions">
                    <button onClick={() => onOpenTeam(sp.team, origin?.id)}>Open {name(sp.team)} plan</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <h3 className="small faint" style={{ margin: '20px 0 6px' }}>Team plans</h3>
      <div className="team-list">
        {teams.map((t) => (
          <div key={t.ref.id} className="team-row" title={t.error ?? t.ref.path}>
            <Icon name="file" size={14} />
            <span className="grow">{t.name} <span className="faint small">{t.ref.path}</span></span>
            {t.loaded
              ? <button className="icon-btn small" aria-label={`Open ${t.name}`} title="Open" onClick={() => onOpenTeam(t.ref.id)}><Icon name="right" size={12} /></button>
              : <span className="problem">Not found</span>}
            <button className="icon-btn small" aria-label={`Remove ${t.name}`} title="Remove from the company view (the plan file stays)" onClick={() => onRemoveTeam(t.ref)}><Icon name="close" size={12} /></button>
          </div>
        ))}
      </div>
      <div className="drawer-foot">
        <span className="faint small">Team plans link to each other with <code>after team:id</code></span>
        <button onClick={onAddTeams} style={{ whiteSpace: 'nowrap', flex: '0 0 auto' }}><Icon name="plus" size={12} /> Add team plans</button>
      </div>
    </aside>
  );
}
