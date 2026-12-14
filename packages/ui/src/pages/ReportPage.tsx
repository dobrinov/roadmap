import { useMemo, useState } from 'react';
import {
  type Day, type Doc, type Issue, type ReportGoal, type ReportItem, type ReportKind, type UpdateStatus, LIGHT_NAMES, REPORT_KIND_NAMES, addSent, docToday,
  dateChangesSummary, formatLong, goalReport, goalSummary, periodOf, rangeLabel, reportPeriod, reportText, sentFor,
} from '@gantt/core';
import { Icon } from '../icons';
import { Linkify } from '../Linkify';
import type { Platform } from '../platform';
import { svgToPng } from '../export';
import { reportSvg } from '../reportImage';

/**
 * A week's report, opened from Log › Reports. The weekly report for leaders: each goal of the roadmap with a traffic light (hover it for why), opening to its
 * initiatives and what was delivered, the problems and risks with what we're doing about them, and the decisions.
 * Each line opens to its context and the threads it came from. Topics off the roadmap come last, without a light.
 */

const LIGHT_LABEL = LIGHT_NAMES;
const KIND_LABEL = REPORT_KIND_NAMES;
const CHIPS: Array<{ kinds: ReportKind[]; one: string; many: string; tone: string }> = [
  { kinds: ['delivered', 'reached'], one: 'delivered', many: 'delivered', tone: 'ok' },
  { kinds: ['problem'], one: 'problem', many: 'problems', tone: 'risk' },
  { kinds: ['risk'], one: 'risk', many: 'risks', tone: 'watch' },
  { kinds: ['decided'], one: 'decision', many: 'decisions', tone: 'info' },
];

const summary = goalSummary;

export function ReportPage({ doc, issues, path, platform, font, logo, startWeek, commit, onClose }: {
  doc: Doc; issues: Issue[]; path: string; platform: Platform; font: string; logo?: string | null;
  /** The week to open (its Monday): the latest report when left out. */
  startWeek?: Day;
  /** Records in the plan that the report was sent. */
  commit: (text: string, message: string) => void;
  onClose: () => void;
}) {
  const today = docToday(doc);
  const latest = reportPeriod(today).week;
  const [week, setWeek] = useState<Day>(startWeek !== undefined && startWeek <= latest ? startWeek : latest);
  const [note, setNote] = useState<string | null>(null);
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(null), 2600); };
  const { end } = periodOf(week, today);
  const report = useMemo(() => goalReport(doc, week, issues, end), [doc, week, issues, end]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [openItem, setOpenItem] = useState<Record<string, boolean>>({});
  const all = [...report.goals, ...report.offRoadmap].filter((g) => g.groups.length);
  const allOpen = all.length > 0 && all.every((g) => open[g.id]);

  const goalRow = (g: ReportGoal) => {
    const light = g.light ?? 'off';
    const isOpen = !!open[g.id] && g.groups.length > 0;
    return (
      <div className="rp-goal" key={g.id}>
        <button className="rp-goal-row" aria-expanded={isOpen} disabled={!g.groups.length}
          onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>
          <span className="rp-light-wrap">
            <span className={`rp-light ${light}`} aria-label={LIGHT_LABEL[light]} />
            <span className="rp-tip" role="tooltip"><b>{LIGHT_LABEL[light]}.</b> {g.why}</span>
          </span>
          <span className="rp-goal-text">
            <span className="rp-goal-name">{g.name}</span>
            <span className="rp-goal-line">{summary(g)}</span>
          </span>
          <span className="rp-chips">
            {CHIPS.map((c) => {
              const n = c.kinds.reduce((s, k) => s + (g.counts[k] ?? 0), 0);
              return n ? <span key={c.one} className={`rp-chip ${c.tone}`}>{n} {n === 1 ? c.one : c.many}</span> : null;
            })}
          </span>
          {g.groups.length > 0 && <Icon name="chevron" size={14} style={{ transform: isOpen ? 'rotate(90deg)' : undefined }} />}
        </button>
        {isOpen && (
          <div className="rp-goal-body">
            {g.light && g.light !== 'none' && (
              <p className={`rp-why ${g.light}`}><b>Why {LIGHT_LABEL[g.light].toLowerCase()}:</b> {g.why}</p>
            )}
            {g.groups.map((grp) => (
              <div className="rp-group" key={grp.id}>
                {grp.name && <span className="rp-group-name">{grp.name}</span>}
                {grp.items.map((it) => itemRow(it))}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const itemRow = (it: ReportItem) => {
    const more = !!it.context || it.sources.length > 0;
    const isOpen = more && !!openItem[it.key];
    return (
      <div className={`rp-item ${it.kind}${isOpen ? ' open' : ''}`} key={it.key}>
        <button className="rp-item-row" aria-expanded={more ? isOpen : undefined} disabled={!more}
          onClick={() => setOpenItem((o) => ({ ...o, [it.key]: !o[it.key] }))}>
          <span className="rp-kind">{KIND_LABEL[it.kind]}</span>
          <span className="rp-item-text">
            <span>{it.text}{it.carried && <span className="rp-carried"> · still open</span>}</span>
            {it.doing && <span className="rp-doing">→ {it.doing}</span>}
            {it.need && <span className="rp-need">Needs: {it.need}</span>}
          </span>
          {more && <span className="rp-more">{isOpen ? 'Hide' : 'Context'}</span>}
        </button>
        {isOpen && (
          <div className="rp-context">
            {it.context && <>
              <span className="rp-context-head"><Icon name="sparkle" size={12} /> Context · AI-generated, check the sources</span>
              <p>{it.context}</p>
            </>}
            <div className="rp-sources">
              {it.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><Icon name="open" size={12} /> {s.label || s.url}</a>
              ))}
              {!it.sources.length && <span className="muted">No thread found: from the team’s notes.</span>}
            </div>
          </div>
        )}
      </div>
    );
  };

  // ── Sharing: a picture, text for Slack, and a link that opens this week's report ──
  const link = platform.planLink?.(path, { page: 'report', week }) ?? null;
  const fileName = `${doc.title ?? 'Plan'} weekly report ${rangeLabel(week, end)}`;
  const picture = () => svgToPng(reportSvg(doc, report, { font, brand: doc.brand.name, logo }), 2);
  const savePicture = async () => {
    try { if (await platform.saveExport(`${fileName}.png`, 'png', await picture())) flash('Picture saved'); } catch { flash('Couldn’t make the picture'); }
  };
  const copy = async (s: string, done: string) => {
    try { await navigator.clipboard.writeText(s); flash(done); } catch { flash('Couldn’t copy'); }
  };

  const sent = sentFor(doc, week);
  const markSent = () => {
    const statuses: Record<string, UpdateStatus> = {};
    for (const g of report.goals) for (const grp of g.groups) if (grp.initiativeId && grp.assessment) statuses[grp.initiativeId] = grp.assessment.status;
    // Sent today, for the week it reports on.
    commit(addSent(doc, { on: today, week, statuses }), `Sent the weekly report for ${rangeLabel(week, end)}`);
    flash('Marked as sent');
  };

  const onRoadmap = report.goals;
  const off = report.offRoadmap;
  return (
    <div className="page report-page">
      <div className="rp-col">
        <header className="rp-head">
          <div className="rp-title">
            <span className="rp-eyebrow">{doc.title ? `${doc.title} · ` : ''}Weekly report</span>
            <h1>{rangeLabel(week, end)}</h1>
          </div>
          <div className="rp-head-actions">
            <div className="segmented" role="group" aria-label="Week">
              <button aria-label="Week before" onClick={() => setWeek(week - 7)}><Icon name="left" size={12} /></button>
              <button aria-pressed={week === latest} onClick={() => setWeek(latest)}>Latest</button>
              <button aria-label="Week after" disabled={week >= latest} onClick={() => setWeek(week + 7)}><Icon name="right" size={12} /></button>
            </div>
            <button disabled={!all.length} onClick={() => setOpen(allOpen ? {} : Object.fromEntries(all.map((g) => [g.id, true])))}>
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
            <button className="icon-btn rp-close" aria-label="Close" data-tip="Close (Esc)" onClick={onClose} autoFocus><Icon name="close" size={16} /></button>
          </div>
        </header>
        <div className="rp-share" role="group" aria-label="Share the report">
          <button className="small" onClick={() => void savePicture()}><Icon name="image" size={13} /> Download PNG</button>
          <button className="small" onClick={() => void copy(reportText(doc, report, link ? { link } : {}), 'Copied for Slack. Paste it into a message.')}><Icon name="copy" size={13} /> Copy for Slack</button>
          {link && <button className="small" onClick={() => void copy(link, 'Link copied. It opens this report.')}><Icon name="share" size={13} /> Copy link</button>}
          <span className="grow" />
          {sent ? <span className="rp-note"><Icon name="check" size={12} /> Sent {formatLong(sent.on)}</span>
            : <button className="small" onClick={markSent} title="Records it in the plan, so the next report shows what changed"><Icon name="check" size={13} /> Mark as sent</button>}
          {note && <span className="rp-note" role="status">{note}</span>}
        </div>
        {onRoadmap.length > 0 && (
          <section aria-labelledby="rp-roadmap">
            <h2 id="rp-roadmap" className="rp-section">Roadmap goals</h2>
            <div className="rp-card">{onRoadmap.map(goalRow)}</div>
          </section>
        )}
        {report.dateChanges.length > 0 && (
          <section aria-labelledby="rp-dates">
            <h2 id="rp-dates" className="rp-section">Date changes</h2>
            <div className="rp-card rp-dates">
              <p className="rp-dates-sum">{dateChangesSummary(report.dateChanges)}</p>
              {report.dateChanges.map((c) => (
                <div className="rp-date" key={c.key}>
                  <span className="rp-date-what">
                    <span className="rp-date-title">{c.title}</span>
                    {(c.initiative || c.goal) && <span className="rp-date-where">{[c.initiative, c.goal].filter(Boolean).join(' · ')}</span>}
                  </span>
                  <span className="rp-date-when"><s>{c.from}</s> → <b>{c.to}</b></span>
                  <span className={`shift ${c.tone}`}>{c.shift}</span>
                  {c.reason && <span className="rp-date-why"><Linkify text={c.reason} /></span>}
                </div>
              ))}
            </div>
          </section>
        )}
        {off.length > 0 && (
          <section aria-labelledby="rp-off">
            <h2 id="rp-off" className="rp-section">Not on the roadmap</h2>
            <div className="rp-card">{off.map(goalRow)}</div>
          </section>
        )}
      </div>
    </div>
  );
}
