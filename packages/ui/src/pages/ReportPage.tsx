import { useMemo, useState } from 'react';
import {
  type AddedLine, type AreaCall, type Curation, type Day, type DateGroup, type Doc, type InitiativeLine, type Issue, type NoteKind, type Release,
  type ReleaseRow, type ReportGoal, type ReportItem, type ReportKind, type UpdateStatus,
  CONFIDENCE_NAMES, CONFIDENCE_NEEDS_WHY, CONFIDENCE_STEPS, REPORT_KIND_NAMES, STATUS_NAMES, STATUSES, addSent, areasToConfirm, confidenceDelta,
  docToday, formatLong, goalReport, launchSnapshot, logOnlySummary, parse, periodOf, progressLine, rangeLabel, releaseRows, reopenReport, reportPeriod,
  reportSections, reportText, saveReview, shortDay,
} from '@gantt/core';
import { Icon } from '../icons';
import { Linkify, pasteLink } from '../Linkify';
import type { Platform } from '../platform';
import { svgToPng } from '../export';
import { reportSvg } from '../reportImage';

/**
 * A week's report, opened from Log › Reports: what leaders get from the week.
 *
 * Until it's posted, it opens on the review: area by area (worst first), the person confirms a light and how sure we
 * are it lands as planned, says why when that's under 70%, and curates the lines from the log (rephrase, leave out,
 * add). The app fills everything in as a suggestion. Once every area is confirmed it can be posted, and only then
 * downloaded, copied for Slack or shared by link. The log is the raw record and stays as it is.
 *
 * Posted, it's what leaders read: a tile per area (light, confidence and its trend, why), then risks, blockers and
 * help needed, then the release schedule.
 */

const KIND_LABEL = REPORT_KIND_NAMES;
/** What counts as progress in an area; blockers and risks have their own section. */
const PROGRESS_KINDS: ReportKind[] = ['delivered', 'reached', 'decided', 'happened'];
const progressOf = (g: ReportGoal) => g.groups.flatMap((grp) => grp.items.filter((it) => PROGRESS_KINDS.includes(it.kind))
  .map((item) => ({ name: grp.name && grp.id !== 'other' ? grp.name : g.name, item })));
const LIGHT: Record<UpdateStatus, 'green' | 'amber' | 'red' | 'done'> = { 'on-track': 'green', watch: 'amber', 'at-risk': 'red', done: 'done' };
/** What each light asks of leaders: red is for what is urgent, so it keeps its meaning. */
const LIGHT_MEANS: Record<UpdateStatus, string> = {
  'at-risk': 'Red: a launch will slip, or we need leaders to act now.',
  watch: 'Amber: a risk with a plan and a date we will know by.',
  'on-track': 'Green: on track; nothing needed from leaders.',
  done: 'Done: delivered.',
};
const RANK: Record<UpdateStatus, number> = { 'at-risk': 0, watch: 1, 'on-track': 2, done: 3 };

interface Draft {
  headline: string;
  summary: string;
  calls: Record<string, { status: UpdateStatus; message: string }>;
  /** Areas confirmed so far. */
  areas: Record<string, AreaCall>;
  /** What Claude suggested for each area, kept until the report is posted. */
  suggest: Record<string, AreaCall>;
  /** Each launch's own light and words, when they differ from its initiative's. */
  releases: Record<string, { status: UpdateStatus; why?: string }>;
  say: Record<string, string>;
  /** What leaders are asked for on a line, in the review's words. */
  need: Record<string, string>;
  pick: Record<string, 'in' | 'out'>;
  added: AddedLine[];
}

function draftOf(lines: InitiativeLine[], headline = '', summary = '', cur: Curation = {}): Draft {
  return {
    headline, summary,
    calls: Object.fromEntries(lines.filter((l) => l.chosen).map((l) => [l.id, { status: l.status, message: l.message ?? '' }])),
    areas: { ...cur.areas }, suggest: { ...cur.suggest }, releases: { ...cur.releases }, say: { ...cur.say }, need: { ...cur.need }, pick: { ...cur.pick }, added: [...(cur.added ?? [])],
  };
}

/** Kinds of line the review can add: what leaders care about. */
const ADD_KINDS: Array<{ kind: NoteKind; label: string }> = [
  { kind: 'delivered', label: 'Delivered' }, { kind: 'problem', label: 'Blocker' }, { kind: 'risk', label: 'Risk' }, { kind: 'decided', label: 'Decision' },
];

function reviewOf(week: Day, d: Draft) {
  const statuses: Record<string, UpdateStatus> = {};
  const messages: Record<string, string> = {};
  for (const [id, c] of Object.entries(d.calls)) {
    statuses[id] = c.status;
    if (c.message.trim()) messages[id] = c.message.trim();
  }
  const say = Object.fromEntries(Object.entries(d.say).filter(([, t]) => t.trim()).map(([r, t]) => [r, t.trim()]));
  const added = d.added.filter((a) => a.text.trim());
  return {
    week, statuses, messages, ...(d.headline.trim() ? { headline: d.headline.trim() } : {}), ...(d.summary.trim() ? { summary: d.summary.trim() } : {}),
    ...(Object.keys(d.areas).length ? { areas: d.areas } : {}), ...(Object.keys(d.suggest).length ? { suggest: d.suggest } : {}),
    ...(Object.keys(d.releases).length ? { releases: d.releases } : {}),
    ...(Object.keys(say).length ? { say } : {}), ...(Object.keys(d.need).length ? { need: d.need } : {}), ...(Object.keys(d.pick).length ? { pick: d.pick } : {}), ...(added.length ? { added } : {}),
  };
}

/** A small line of an area's confidence over the weeks, this week last. */
function Spark({ values, light, w = 96, h = 32 }: { values: number[]; light: string; w?: number; h?: number }) {
  const y = (v: number) => (h - 2 - (v / 100) * (h - 4)).toFixed(1);
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const pts = values.length > 1 ? values.map((v, i) => `${(i * step).toFixed(1)},${y(v)}`).join(' ') : `${w - 8},${y(values[0]!)} ${w},${y(values[0]!)}`;
  return (
    <svg className={`rp-spark ${light}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Confidence: ${values.join('%, ')}%`}>
      <line x1="0" x2={w} y1={y(CONFIDENCE_NEEDS_WHY)} y2={y(CONFIDENCE_NEEDS_WHY)} className="rp-spark-70" />
      <polyline points={pts} />
      <circle cx={w} cy={y(values.at(-1)!)} r="3" />
    </svg>
  );
}

export function ReportPage({ doc, issues, path, platform, font, logo, startWeek, commit, onClose }: {
  doc: Doc; issues: Issue[]; path: string; platform: Platform; font: string; logo?: string | null;
  /** The week to open (its Monday): the latest report when left out. */
  startWeek?: Day;
  /** Changes the plan: saves the review, posts the report or takes it back to a draft. */
  commit: (text: string, message: string) => void;
  onClose: () => void;
}) {
  const today = docToday(doc);
  const latest = reportPeriod(today).week;
  const [week, setWeekRaw] = useState<Day>(startWeek !== undefined && startWeek <= latest ? startWeek : latest);
  const [note, setNoteMsg] = useState<string | null>(null);
  const flash = (m: string) => { setNoteMsg(m); setTimeout(() => setNoteMsg(null), 2800); };
  const { end } = periodOf(week, today);
  const saved = useMemo(() => goalReport(doc, week, issues, end), [doc, week, issues, end]);
  const posted = saved.sentOn !== undefined;

  // The review: what's saved in the plan, plus what the person changed since (not saved yet).
  const [changed, setChanged] = useState<Draft | null>(null);
  const base = useMemo(() => (posted ? null : draftOf(saved.goals.flatMap((g) => g.initiatives), saved.headline, saved.summary, saved.curation)), [posted, saved]);
  // The working draft stays after a save: the plan may take a moment to catch up, and the next confirm builds on it.
  const draft = changed ?? base;
  const dirty = !!changed && !!base && JSON.stringify(reviewOf(week, changed)) !== JSON.stringify(reviewOf(week, base));
  const setDraft = (d: Draft) => setChanged(d);
  const previewDoc = useMemo(() => (changed && !posted ? parse(saveReview(doc, reviewOf(week, changed))) : null), [doc, changed, week]);
  const report = useMemo(() => (previewDoc ? goalReport(previewDoc, week, issues, end) : saved), [previewDoc, saved, week, issues, end]);
  const [mode, setMode] = useState<'review' | 'preview'>('review');
  const reviewing = !posted && mode === 'review';
  const setWeek = (w: Day) => { setWeekRaw(w); setChanged(null); setStep(null); setWork({}); };

  // ── Areas, worst first; the one being reviewed; its values while the person changes them ──
  const areas = useMemo(() => [...report.goals].sort((a, b) => RANK[(a.call ?? a.suggested)!.status] - RANK[(b.call ?? b.suggested)!.status]), [report]);
  const toConfirm = areasToConfirm(report);
  const [step, setStep] = useState<string | null>(null);
  const current = step ?? (toConfirm.length ? (areas.find((g) => toConfirm.includes(g))?.id ?? 'overview') : 'overview');
  const [work, setWork] = useState<Record<string, AreaCall>>({});
  // Until it's confirmed, the light and confidence start from the app's suggestion; the reason is the reviewer's to write.
  const areaValue = (g: ReportGoal): AreaCall => work[g.id] ?? g.call ?? { status: g.suggested!.status, confidence: g.suggested!.confidence };
  const setArea = (g: ReportGoal, patch: Partial<AreaCall>) => setWork({ ...work, [g.id]: { ...areaValue(g), ...patch } });

  /** Saves the review in the plan: everyone with the link sees it, and the work survives a closed tab. */
  const saveDraft = (d: Draft, message: string) => {
    commit(saveReview(doc, reviewOf(week, d)), message);
    setChanged(d);
  };
  const confirmArea = (g: ReportGoal) => {
    if (!draft) return;
    const v = areaValue(g);
    const call: AreaCall = { status: v.status, confidence: v.confidence, ...(v.why?.trim() ? { why: v.why.trim() } : {}) };
    saveDraft({ ...draft, areas: { ...draft.areas, [g.id]: call } }, `Confirmed ${g.name} in the weekly report for ${rangeLabel(week, end)}`);
    const { [g.id]: _, ...rest } = work;
    setWork(rest);
    const next = areas.find((a) => a.id !== g.id && toConfirm.some((t) => t.id === a.id));
    setStep(next?.id ?? 'releases');
  };

  // ── Curating: a line in other words, in or out, or added. The log stays as it is. ──
  const [editing, setEditing] = useState<{ ref: string; text: string } | null>(null);
  const pick = (ref: string, p: 'in' | 'out') => draft && setDraft({ ...draft, pick: { ...draft.pick, [ref]: p } });
  const sayIt = (ref: string, text: string, logged: string) => {
    if (!draft) return;
    const say = { ...draft.say };
    if (!text.trim() || text.trim() === logged.trim()) delete say[ref]; else say[ref] = text.trim();
    setDraft({ ...draft, say });
    setEditing(null);
  };
  const setAdded = (i: number, a: AddedLine | null) => {
    if (!draft) return;
    const added = [...draft.added];
    if (a) added[i] = a; else added.splice(i, 1);
    setDraft({ ...draft, added });
    setEditing(null);
  };
  const editor = (ref: string, logged: string, save: (t: string) => void) => editing?.ref === ref && (
    <div className="rp-say">
      <textarea rows={2} value={editing.text} autoFocus aria-label="What leaders read"
        onChange={(e) => setEditing({ ref, text: e.target.value })} onPaste={(e) => pasteLink(e, (text) => setEditing({ ref, text }))}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(editing.text); } if (e.key === 'Escape') setEditing(null); }} />
      <span className="rp-say-actions">
        <span className="small muted grow">{logged && <>In the log: <Linkify text={logged} />. </>}Select words and paste a link to link them.</span>
        <button className="small" onClick={() => setEditing(null)}>Cancel</button>
        <button className="small primary" onClick={() => save(editing.text)}>Done</button>
      </span>
    </div>
  );
  const controls = (ref: string, text: string, inReport: boolean) => reviewing && (
    <span className="rp-curate">
      {inReport && <button className="small" onClick={() => setEditing({ ref, text })}>Rephrase</button>}
      <button className="small" onClick={() => pick(ref, inReport ? 'out' : 'in')} title={inReport ? 'Leave it out of the report; it stays in the log' : 'Put it in the report'}>
        {inReport ? 'Leave out' : 'Put in'}
      </button>
    </span>
  );
  const [adding, setAdding] = useState<{ goal: string; kind: NoteKind; about: string; text: string } | null>(null);
  const addLine = () => {
    if (!draft || !adding?.text.trim()) return;
    setDraft({ ...draft, added: [...draft.added, { kind: adding.kind, about: adding.about, text: adding.text.trim() }] });
    setAdding(null);
  };
  const addForm = (g: ReportGoal) => (adding?.goal === g.id ? (
    <div className="rp-add">
      <select aria-label="Kind" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as NoteKind })}>
        {ADD_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
      </select>
      <select aria-label="About" value={adding.about} onChange={(e) => setAdding({ ...adding, about: e.target.value })}>
        {doc.visions.find((v) => v.id === g.id)?.initiatives.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
        <option value={g.id}>The whole area</option>
      </select>
      <input className="grow" autoFocus value={adding.text} maxLength={300} placeholder="What leaders should read" aria-label="Line"
        onChange={(e) => setAdding({ ...adding, text: e.target.value })} onPaste={(e) => pasteLink(e, (text) => setAdding({ ...adding, text }))}
        onKeyDown={(e) => { if (e.key === 'Enter') addLine(); if (e.key === 'Escape') setAdding(null); }} />
      <button className="small" onClick={() => setAdding(null)}>Cancel</button>
      <button className="small primary" disabled={!adding.text.trim()} onClick={addLine}>Add</button>
    </div>
  ) : (
    <button className="link small rp-add-open" onClick={() => setAdding({ goal: g.id, kind: 'delivered', about: doc.visions.find((v) => v.id === g.id)?.initiatives[0]?.id ?? g.id, text: '' })}>
      <Icon name="plus" size={12} /> Add a line
    </button>
  ));

  const [openItem, setOpenItem] = useState<Record<string, boolean>>({});
  const itemRow = (it: ReportItem, where?: string, isNew?: boolean, compact?: boolean) => {
    const more = !!it.context || it.sources.length > 0;
    const isOpen = more && !!openItem[it.key];
    return (
      <div className={`rp-item ${it.kind}${isOpen ? ' open' : ''}${it.brief ? '' : ' out'}`} key={it.key}>
        <div className="rp-item-line">
          <button className="rp-item-row" aria-expanded={more ? isOpen : undefined} disabled={!more}
            onClick={() => setOpenItem((o) => ({ ...o, [it.key]: !o[it.key] }))}>
            <span className="rp-kind">{KIND_LABEL[it.kind]}</span>
            <span className="rp-item-text">
              {(where || isNew) && <span className="rp-where">{isNew && <span className="rp-new">New</span>}{where}</span>}
              <span>{it.move ? `${it.move.what}: ${it.move.from ? `${it.move.from} → ` : ''}${it.move.to}${it.text ? ` · ${it.text}` : ''}` : <Linkify text={it.text} />}
                {it.carried && <span className="rp-carried"> · open since {shortDay(it.on)}</span>}</span>
              {it.doing && !compact && <span className="rp-doing">→ <Linkify text={it.doing} /></span>}
              {it.need && <span className="rp-need">Help needed: <Linkify text={it.need} /></span>}
            </span>
            {more && <span className="rp-more">{isOpen ? 'Hide' : 'Context'}</span>}
          </button>
          {it.added !== undefined ? reviewing && (
            <span className="rp-curate">
              <button className="small" onClick={() => setEditing({ ref: it.ref, text: it.text })}>Rephrase</button>
              <button className="small" onClick={() => setAdded(it.added!, null)}>Remove</button>
            </span>
          ) : controls(it.ref, it.text, it.brief)}
        </div>
        {it.added !== undefined
          ? editor(it.ref, '', (t) => t.trim() ? setAdded(it.added!, { ...draft!.added[it.added!]!, text: t.trim() }) : setAdded(it.added!, null))
          : editor(it.ref, it.logged ?? it.text, (t) => sayIt(it.ref, t, it.logged ?? it.text))}
        {it.logged && !editing && reviewing && <span className="rp-logged small muted">Rephrased. In the log: <Linkify text={it.logged} /></span>}
        {it.added !== undefined && reviewing && <span className="rp-logged small muted">Added in the review; not in the log.</span>}
        {isOpen && (
          <div className="rp-context">
            {it.context && <>
              <span className="rp-context-head"><Icon name="sparkle" size={12} /> Context · AI-generated, check the sources</span>
              <p><Linkify text={it.context} /></p>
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

  const dateRow = (g: DateGroup, inReport: boolean) => {
    const isOpen = !!openItem[g.key];
    return (
      <div className={`rp-date-group${inReport ? '' : ' out'}`} key={g.key}>
        <div className="rp-item-line">
          <button className="rp-date-row" aria-expanded={isOpen} onClick={() => setOpenItem((o) => ({ ...o, [g.key]: !o[g.key] }))}>
            <span className="rp-date-what">
              <span className="rp-date-title">{g.reason ? <Linkify text={g.reason} /> : g.what}</span>
              {g.reason && <span className="rp-date-where">{g.what}</span>}
            </span>
            <span className={`shift ${g.tone}`}>{g.shift}</span>
          </button>
          {controls(g.ref, g.reason ?? '', inReport)}
        </div>
        {editor(g.ref, g.logged ?? g.reason ?? '', (t) => sayIt(g.ref, t, g.logged ?? g.reason ?? ''))}
        {g.logged && !editing && reviewing && <span className="rp-logged small muted">Rephrased. In the log: {g.logged}</span>}
        {isOpen && (
          <div className="rp-date-list">
            {g.changes.map((c) => (
              <span className="rp-date-one" key={c.key}>
                <span>{c.title}</span>
                <span className="rp-date-when"><s>{c.from}</s> → <b>{c.to}</b></span>
                <span className={`shift ${c.tone}`}>{c.shift}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  const releaseRow = (r: Release) => (
    <div className="rp-release" key={r.id}>
      <span className={`rp-light ${LIGHT[r.status]}`} aria-label={STATUS_NAMES[r.status]} />
      <span className="rp-release-what">
        <span className="rp-release-title">{r.title}</span>
        {r.goal && <span className="rp-date-where">{r.goal}</span>}
      </span>
      <span className="rp-release-when">
        <b>{r.done ? `Launched ${r.date}` : r.date}</b>
        {r.was !== undefined ? <span className={`shift ${r.tone}`}>was {shortDay(r.was)} · {r.shift}</span> : r.isNew ? <span className="shift same">new</span> : <span className="shift same">no change</span>}
      </span>
      <span className="rp-release-why"><Linkify text={r.why} /></span>
    </div>
  );

  /** Launches with the same news as one row. */
  const releaseGroupRow = (row: ReleaseRow) => {
    if (row.releases.length === 1) return releaseRow(row.releases[0]!);
    const oneDate = new Set(row.releases.map((r) => r.date)).size === 1;
    return (
    <div className="rp-release" key={row.releases.map((r) => r.id).join()}>
      <span className={`rp-light ${LIGHT[row.status]}`} aria-label={STATUS_NAMES[row.status]} />
      <span className="rp-release-what">
        {row.releases.map((r) => <span className="rp-release-title" key={r.id}>{r.title}{!oneDate && <span className="rp-date-where"> {r.date}</span>}</span>)}
      </span>
      <span className="rp-release-when">{oneDate && <b>{row.releases[0]!.date}</b>}<span className={`shift ${row.change.includes('later') ? 'later' : 'same'}`}>{row.change}</span></span>
      <span className="rp-release-why"><Linkify text={row.why} /></span>
    </div>
    );
  };

  // ── Sharing, once posted: a picture, text for Slack, and a link that opens this week's report ──
  const link = platform.planLink?.(path, { page: 'report', week }) ?? null;
  const fileName = `${doc.title ?? 'Plan'} weekly report ${rangeLabel(week, end)}`;
  const savePicture = async () => {
    try { if (await platform.saveExport(`${fileName}.png`, 'png', await svgToPng(reportSvg(doc, report, { font, brand: doc.brand.name, logo }), 2))) flash('Picture saved'); } catch { flash('Couldn’t make the picture'); }
  };
  const copy = async (s: string, done: string) => {
    try { await navigator.clipboard.writeText(s); flash(done); } catch { flash('Couldn’t copy'); }
  };
  const post = () => {
    if (!draft || toConfirm.length) return;
    commit(addSent(doc, { ...reviewOf(week, draft), on: today, launches: launchSnapshot(doc) }), `Posted the weekly report for ${rangeLabel(week, end)}`);
    setChanged(null);
    setMode('review');
    if (link) void copy(link, 'Posted. The link is copied: paste it where leaders will see it.');
    else flash('Posted. Download it or copy it for Slack.');
  };
  const reopen = () => {
    commit(reopenReport(doc, week), `Took the weekly report for ${rangeLabel(week, end)} back to a draft`);
    setMode('review');
    flash('Back to a draft. Change what you need, then post it again.');
  };

  const more = logOnlySummary(report);
  const sections = useMemo(() => ({ ...reportSections(report), progressOff: report.offRoadmap.filter((g) => progressOf(g).length) }), [report]);
  const [openTile, setOpenTile] = useState<string | null>(null);
  const [showTrend, setShowTrend] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const confirmed = report.goals.length - toConfirm.length;
  /** Areas with a figure from an earlier posted week: only they have a change or a trend to show. */
  const withHistory = report.goals.filter((g) => (g.history?.length ?? 0) > 0);

  // ── The reader's view ──
  const tile = (g: ReportGoal) => {
    const c = g.call ?? g.suggested!;
    const d = confidenceDelta(g);
    const light = LIGHT[c.status];
    const isOpen = openTile === g.id;
    const progress = progressOf(g);
    const why = g.call || c.confidence < CONFIDENCE_NEEDS_WHY ? c.why : undefined;
    return (
      <div className={`rp-tile ${light}${isOpen ? ' open' : ''}`} key={g.id}>
        <button className="rp-tile-head" aria-expanded={isOpen} onClick={() => setOpenTile(isOpen ? null : g.id)}>
          <span className="rp-tile-top">
            <span className={`rp-light ${light}`} aria-hidden="true" />
            <span className="rp-tile-name">{g.name}</span>
            <span className="rp-tile-status">{STATUS_NAMES[c.status]}{!g.call && ' · suggested'}</span>
          </span>
          <span className="rp-tile-conf">
            <span className="rp-tile-pct">{c.confidence}%</span>
            {/* A change and a trend only once there's an earlier week to compare with. */}
            {d !== null && <>
              <span className="rp-tile-delta">
                <span className={d < 0 ? 'down' : d ? 'up' : ''}>{d === 0 ? 'No change' : `${d > 0 ? '↑' : '↓'} ${Math.abs(d)}`}</span>
                <span className="muted">since last week</span>
              </span>
              <Spark values={[...(g.history ?? []).map((h) => h.confidence), c.confidence]} light={light} w={72} h={28} />
            </>}
          </span>
          <span className="rp-tile-why">{why ? <Linkify text={why} /> : progress.length ? <Linkify text={progressLine(progress, 1)} /> : 'No progress logged this week.'}</span>
        </button>
        {isOpen && (
          <div className="rp-tile-body">
            {g.initiatives.map((l) => (
              <div className="rp-ini" key={l.id}>
                <span className={`rp-light ${LIGHT[l.status]}`} aria-label={STATUS_NAMES[l.status]} />
                <span className="rp-ini-name">{l.name}</span>
                <span className="rp-ini-line">{l.message ? <Linkify text={l.message} /> : <span className="muted">{l.suggested.reason[0]!.toUpperCase() + l.suggested.reason.slice(1)}.</span>}</span>
              </div>
            ))}
            {progress.map(({ name, item }) => itemRow(item, name))}
            {(g.launches?.length ?? 0) > 0 && <>
              <h3 className="rp-subsection">Launches</h3>
              <div className="rp-card">{releaseRows(g.launches!).map(releaseGroupRow)}</div>
            </>}
          </div>
        )}
      </div>
    );
  };

  const readerView = (
    <>
      {(report.headline || report.summary) && (
        <section className="rp-brief" aria-label="Summary">
          {report.headline && <h2 className="rp-headline">{report.headline}</h2>}
          {report.summary && <p><Linkify text={report.summary} /></p>}
        </section>
      )}

      <section aria-labelledby="rp-areas">
        <div className="rp-section-row">
          <h2 id="rp-areas" className="rp-section">Areas · how sure we are</h2>
          {withHistory.length > 0 && <button className="link small" aria-expanded={showTrend} onClick={() => setShowTrend(!showTrend)}>{showTrend ? 'Hide' : 'Show'} confidence over the weeks</button>}
        </div>
        <div className="rp-tiles">{report.goals.map(tile)}</div>
        {showTrend && withHistory.length > 0 && (
          <div className="rp-trends">
            {withHistory.map((g) => {
              const c = g.call ?? g.suggested!;
              const reasons = [...(c.confidence < CONFIDENCE_NEEDS_WHY && c.why ? [{ week, why: c.why }] : []), ...[...(g.history ?? [])].reverse().filter((h) => h.why)];
              return (
                <div className="rp-trend" key={g.id}>
                  <span className="rp-trend-head"><span className={`rp-light ${LIGHT[c.status]}`} aria-hidden="true" /> <b>{g.name}</b> <span className="grow" /> {c.confidence}%</span>
                  <Spark values={[...(g.history ?? []).map((h) => h.confidence), c.confidence]} light={LIGHT[c.status]} w={260} h={60} />
                  {reasons.slice(0, 3).map((r) => <span className="rp-trend-why small" key={r.week}><b>{shortDay(r.week)}</b> {r.why}</span>)}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="rp-concerns">
        <h2 id="rp-concerns" className="rp-section">Risks, blockers and help needed</h2>
        <div className="rp-card">
          {sections.concerns.some((c) => c.isNew) ? sections.concerns.filter((c) => c.isNew).map((c) => itemRow(c.item, c.area, true))
            : <p className="rp-empty">Nothing new blocked or at risk this week.</p>}
        </div>
        {sections.concerns.some((c) => !c.isNew) && <>
          <h3 className="rp-subsection">Still open from earlier weeks</h3>
          <div className="rp-card rp-still">{sections.concerns.filter((c) => !c.isNew).map((c) => itemRow(c.item, c.area, false, true))}</div>
        </>}
      </section>

      <section aria-labelledby="rp-releases">
        <h2 id="rp-releases" className="rp-section">Release schedule{report.through > end ? ` · to ${shortDay(report.through)}` : ''}</h2>
        <div className="rp-card">
          {!report.releases.some((r) => r.was !== undefined || r.isNew) && <p className="rp-empty">No release dates changed.</p>}
          {releaseRows(sections.changed).map(releaseGroupRow)}
          {sections.unchanged.length > 0 && (
            <p className="rp-unchanged"><span className="rp-light green" /> On track, no change: {sections.unchanged.map((r) => `${r.title} ${r.done ? `launched ${r.date}` : r.date}`).join(' · ')}</p>
          )}
        </div>
        {report.dateGroups.length > 0 && <>
          <h3 className="rp-subsection">Work the releases wait on</h3>
          <div className="rp-card rp-dates">{report.dateGroups.map((g) => dateRow(g, true))}</div>
        </>}
      </section>

      {sections.progressOff.length > 0 && (
        <section aria-labelledby="rp-off">
          <h2 id="rp-off" className="rp-section">Also this week</h2>
          <div className="rp-card">{sections.progressOff.flatMap((g) => progressOf(g).map(({ item }) => itemRow(item, g.name)))}</div>
        </section>
      )}

      {more && (
        <section aria-label="In the log only">
          <button className="link small" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>{more} {showLog ? 'Hide them' : 'Show them'}</button>
          {showLog && report.logOnly.length > 0 && <div className="rp-card rp-logonly">{report.logOnly.map(({ goal, item }) => itemRow(item, goal))}</div>}
        </section>
      )}
    </>
  );

  // ── The review: a rail of steps, and the one open ──
  const area = report.goals.find((g) => g.id === current);
  const areaPane = (g: ReportGoal) => {
    const v = areaValue(g);
    const s = g.suggested!;
    const last = g.history?.at(-1);
    const d = last ? v.confidence - last.confidence : null;
    const needWhy = v.confidence < CONFIDENCE_NEEDS_WHY;
    const canConfirm = !needWhy || !!v.why?.trim();
    // Moved dates read as groups, one a reason, as in the release schedule: not a line each.
    const inReport = g.groups.flatMap((grp) => grp.items.filter((item) => item.kind !== 'moved').map((item) => ({ name: grp.name && grp.id !== 'other' ? grp.name : g.name, item })));
    const titles = new Set(doc.visions.find((v) => v.id === g.id)?.initiatives.map((i) => i.title) ?? []);
    const ofArea = (grp: DateGroup) => grp.changes.some((c) => !!c.initiative && titles.has(c.initiative));
    const moved = [...report.dateGroups.filter(ofArea).map((grp) => ({ grp, in: true })), ...report.droppedDates.filter(ofArea).map((grp) => ({ grp, in: false }))];
    const launchesMoved = report.releases.filter((r) => r.goal === g.name && r.was !== undefined && !g.launches?.includes(r));
    const leftOut = report.logOnly.filter((x) => x.goal === g.name);
    return (
      <div className="rv-pane" key={g.id}>
        <div className="rv-pane-head">
          <h2>{g.name}</h2>
          <span className="small muted">{g.call ? `Confirmed${work[g.id] ? ' · changed, not confirmed yet' : ''}` : 'Not confirmed yet'}</span>
        </div>
        <div className="rv-suggest">
          <Icon name="sparkle" size={14} />
          <span><b>{s.by === 'agent' ? 'Claude' : 'The app'} suggests {STATUS_NAMES[s.status].toLowerCase()}, {s.confidence}%.</b> {s.why}</span>
          <button className="small" onClick={() => setWork({ ...work, [g.id]: { status: s.status, confidence: s.confidence, ...(s.why ? { why: s.why } : {}) } })}>Use it</button>
        </div>

        <div className="rv-field">
          <span className="rv-label-row">
            <span className="rv-label" id={`rv-light-${g.id}`}>Light for leaders</span>
            <span className="small muted">{LIGHT_MEANS[v.status]}</span>
          </span>
          <div className="rv-lights" role="radiogroup" aria-labelledby={`rv-light-${g.id}`}>
            {(['on-track', 'watch', 'at-risk', 'done'] as UpdateStatus[]).map((st) => (
              <button key={st} role="radio" aria-checked={v.status === st} className={`rp-pick ${LIGHT[st]}`} onClick={() => setArea(g, { status: st })}>
                <span className={`rp-light ${LIGHT[st]}`} />{STATUS_NAMES[st]}{st === s.status && <span className="rp-suggested">suggested</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="rv-field">
          <span className="rv-label-row">
            <span className="rv-label" id={`rv-conf-${g.id}`}>How sure are we it lands as planned?</span>
            {last && <span className={`small${d !== null && d < 0 ? ' down' : ' muted'}`}>Last week {last.confidence}% · {d === 0 ? 'no change' : `${d! > 0 ? '↑' : '↓'} ${Math.abs(d!)}`}</span>}
          </span>
          <div className="rv-confs" role="radiogroup" aria-labelledby={`rv-conf-${g.id}`}>
            {CONFIDENCE_STEPS.map((c) => (
              <button key={c} role="radio" aria-checked={v.confidence === c} className="rv-conf" onClick={() => setArea(g, { confidence: c })}>
                <b>{c}%</b><span>{CONFIDENCE_NAMES[c]}</span>
              </button>
            ))}
          </div>
          <label className={`rv-why${needWhy ? ' needed' : ''}`}>
            {needWhy ? `Below ${CONFIDENCE_NEEDS_WHY}%: say why, and what would bring it back` : 'Anything leaders should know (optional)'}
            <textarea rows={3} value={v.why ?? ''} maxLength={400} aria-invalid={!canConfirm}
              placeholder={needWhy ? 'e.g. Legal hasn’t answered; if they do by 17 Dec, the GA holds' : ''}
              onChange={(e) => setArea(g, { why: e.target.value })} onPaste={(e) => pasteLink(e, (why) => setArea(g, { why }))} />
          </label>
        </div>

        {g.initiatives.length > 0 && (
          <details className="rv-inis">
            <summary>Initiatives ({g.initiatives.length}): their lights show on the releases</summary>
            {g.initiatives.map((l) => {
              const c = draft!.calls[l.id] ?? { status: l.status, message: l.message ?? '' };
              const set = (patch: Partial<typeof c>) => setDraft({ ...draft!, calls: { ...draft!.calls, [l.id]: { ...c, ...patch } } });
              return (
                <div className="rp-review-ini" key={l.id}>
                  <span className="rp-review-name">{l.name}</span>
                  <div className="rp-lights" role="radiogroup" aria-label={`${l.name}: light`}>
                    {STATUSES.map((st) => (
                      <button key={st} role="radio" aria-checked={c.status === st} className={`rp-pick ${LIGHT[st]}`} onClick={() => set({ status: st })}>
                        <span className={`rp-light ${LIGHT[st]}`} />{STATUS_NAMES[st]}{st === l.suggested.status && <span className="rp-suggested">suggested</span>}
                      </button>
                    ))}
                  </div>
                  <span className="rp-review-why small muted">App: {l.suggested.reason}.</span>
                  <input className="rp-review-msg" value={c.message} maxLength={200} aria-label={`${l.name}: what leaders should hear`}
                    placeholder="Optional: what leaders should hear" onChange={(e) => set({ message: e.target.value })} />
                </div>
              );
            })}
          </details>
        )}

        <div className="rv-field">
          <span className="rv-label">What leaders read about it</span>
          <div className="rp-card">
            {inReport.length ? inReport.map(({ name, item }) => itemRow(item, name !== g.name ? name : undefined))
              : <p className="rp-empty">Nothing logged for this area this week.</p>}
            {addForm(g)}
          </div>
          {(g.launches?.length ?? 0) > 0 && <>
            <span className="rv-label">Its launches</span>
            <div className="rp-card">{g.launches!.map(releaseRow)}</div>
            {g.launches!.some((r) => r.goal !== g.name) && <span className="small muted">Launches from other areas count here too (<code>also {g.id}</code> in the plan).</span>}
          </>}
          {(moved.length > 0 || launchesMoved.length > 0) && <>
            <span className="rv-label">Dates that moved</span>
            <div className="rp-card rp-dates">
              {launchesMoved.map(releaseRow)}
              {moved.map(({ grp, in: inReport }) => dateRow(grp, inReport))}
            </div>
            {launchesMoved.length > 0 && <span className="small muted">Launches get their light and words in Releases and other work.</span>}
          </>}
          {leftOut.length > 0 && (
            <details className="rv-left-out">
              <summary>{leftOut.length} more in the log only</summary>
              <div className="rp-card">{leftOut.map(({ item }) => itemRow(item))}</div>
            </details>
          )}
        </div>

        <div className="rv-foot">
          <span className="small muted grow">{canConfirm ? 'The log stays as it is: this is what leaders read.' : `Say why before you confirm: it's under ${CONFIDENCE_NEEDS_WHY}%.`}</span>
          <button className="primary" disabled={!canConfirm} onClick={() => confirmArea(g)}><Icon name="check" size={13} /> Confirm and next</button>
        </div>
      </div>
    );
  };

  const overviewPane = draft && (
    <div className="rv-pane">
      <div className="rv-pane-head"><h2>Headline and summary</h2><span className="small muted">Optional, but it’s the first thing leaders read</span></div>
      <label className="rp-field">Headline
        <input value={draft.headline} maxLength={120} placeholder="e.g. Wallet approvals slip; GA dates hold" onChange={(e) => setDraft({ ...draft, headline: e.target.value })} />
      </label>
      <label className="rp-field">Summary
        <textarea rows={4} value={draft.summary} maxLength={600} placeholder="Two or three sentences: what changed for the releases, and what you need." onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
      </label>
      <div className="rv-foot">
        <span className="grow" />
        <button className="primary" onClick={() => { if (dirty) saveDraft(draft, `Wrote the headline of the weekly report for ${rangeLabel(week, end)}`); setStep(areas.find((a) => toConfirm.includes(a))?.id ?? 'releases'); }}>Next</button>
      </div>
    </div>
  );

  const releasesPane = (
    <div className="rv-pane">
      <div className="rv-pane-head"><h2>Releases and other work</h2><span className="small muted">Lights come from the initiatives; rephrase or leave out the date changes</span></div>
      <div className="rp-card">{report.releases.filter((r) => !r.done).map((r) => {
        const c = draft!.releases[r.id];
        const set = (patch: Partial<{ status: UpdateStatus; why: string }>) => setDraft({ ...draft!, releases: { ...draft!.releases, [r.id]: { status: c?.status ?? r.status, why: c?.why ?? r.why, ...patch } } });
        const reset = () => { const { [r.id]: _, ...rest } = draft!.releases; setDraft({ ...draft!, releases: rest }); };
        return (
          <div className="rp-review-ini" key={r.id}>
            <span className="rp-review-name">{r.title}<span className="small muted"> · {r.date}{r.was !== undefined ? ` (was ${shortDay(r.was)})` : ''}</span></span>
            <div className="rp-lights" role="radiogroup" aria-label={`${r.title}: light`}>
              {(['on-track', 'watch', 'at-risk'] as UpdateStatus[]).map((st) => (
                <button key={st} role="radio" aria-checked={r.status === st} className={`rp-pick ${LIGHT[st]}`} onClick={() => set({ status: st })}>
                  <span className={`rp-light ${LIGHT[st]}`} />{STATUS_NAMES[st]}{st === r.suggested.status && <span className="rp-suggested">suggested</span>}
                </button>
              ))}
              {c && <button className="link small" onClick={reset}>Back to the app's</button>}
            </div>
            <span className="rp-review-why small muted">App: {r.suggested.reason}.</span>
            <input className="rp-review-msg" value={c?.why ?? ''} maxLength={240} aria-label={`${r.title}: what leaders should hear`}
              placeholder={r.why} onChange={(e) => set({ why: e.target.value })} />
          </div>
        );
      })}</div>
      {(report.dateGroups.length > 0 || report.droppedDates.length > 0) && <>
        <span className="rv-label">Work the releases wait on</span>
        <div className="rp-card rp-dates">{report.dateGroups.map((g) => dateRow(g, true))}{report.droppedDates.map((g) => dateRow(g, false))}</div>
      </>}
      {report.offRoadmap.length > 0 && <>
        <span className="rv-label">Not in an area</span>
        <div className="rp-card">{report.offRoadmap.flatMap((g) => g.groups.flatMap((grp) => grp.items.map((it) => itemRow(it, g.name))))}</div>
      </>}
      <div className="rv-foot">
        <span className="small muted grow">{toConfirm.length ? `${toConfirm.length} area${toConfirm.length === 1 ? '' : 's'} still to confirm before you can post.` : 'Everything is confirmed. Look at the preview, then post.'}</span>
        {dirty && <button onClick={() => saveDraft(draft!, `Curated the weekly report for ${rangeLabel(week, end)}`)}>Save</button>}
        <button className="primary" onClick={() => setMode('preview')}>Preview</button>
      </div>
    </div>
  );

  const railItem = (id: string, label: React.ReactNode, done: boolean, dot?: string, extra?: React.ReactNode) => (
    <button key={id} className={`rv-step${current === id ? ' on' : ''}`} aria-current={current === id ? 'step' : undefined} onClick={() => setStep(id)}>
      {dot ? <span className={`rp-light ${dot}`} aria-hidden="true" /> : <span className="rv-step-icon" aria-hidden="true" />}
      <span className="rv-step-name">{label}</span>
      {extra}
      <span className={`rv-check${done ? ' done' : ''}`} aria-label={done ? 'Done' : 'To do'}>{done && <Icon name="check" size={11} />}</span>
    </button>
  );

  const reviewView = draft && (
    <div className="rv">
      <nav className="rv-rail" aria-label="Review steps">
        {railItem('overview', 'Headline and summary', !!(draft.headline.trim() || draft.summary.trim()))}
        <span className="rv-rail-label">Areas, worst first</span>
        {areas.map((g) => {
          const v = areaValue(g);
          return railItem(g.id, g.name, !!g.call && !work[g.id] && !toConfirm.includes(g), LIGHT[v.status], <span className="rv-step-pct">{v.confidence}%</span>);
        })}
        <span className="rv-rail-label">Then</span>
        {railItem('releases', 'Releases and other work', false)}
      </nav>
      <main className="rv-main">
        {current === 'overview' ? overviewPane : current === 'releases' ? releasesPane : area ? areaPane(area) : overviewPane}
      </main>
    </div>
  );

  return (
    <div className="page report-page">
      <div className={`rp-col${reviewing ? ' wide' : ''}`}>
        <header className="rp-head">
          <div className="rp-title">
            <span className="rp-eyebrow">{doc.title ? `${doc.title} · ` : ''}Weekly report{posted ? '' : ' · Draft'}</span>
            <h1>{rangeLabel(week, end)}</h1>
          </div>
          <div className="rp-head-actions">
            <div className="segmented" role="group" aria-label="Week">
              <button aria-label="Week before" disabled={dirty} onClick={() => setWeek(week - 7)}><Icon name="left" size={12} /></button>
              <button aria-pressed={week === latest} disabled={dirty} onClick={() => setWeek(latest)}>Latest</button>
              <button aria-label="Week after" disabled={dirty || week >= latest} onClick={() => setWeek(week + 7)}><Icon name="right" size={12} /></button>
            </div>
            <button className="icon-btn rp-close" aria-label="Close" data-tip="Close (Esc)" onClick={onClose} autoFocus><Icon name="close" size={16} /></button>
          </div>
        </header>

        <div className="rp-share" role="group" aria-label={posted ? 'Share the report' : 'Post the report'}>
          {posted ? <>
            <span className="rp-posted"><Icon name="check" size={12} /> Posted {formatLong(report.sentOn!)}</span>
            <button className="small" onClick={() => void savePicture()}><Icon name="image" size={13} /> Download PNG</button>
            <button className="small" onClick={() => void copy(reportText(doc, report, link ? { link } : {}), 'Copied for Slack. Paste it into a message.')}><Icon name="copy" size={13} /> Copy for Slack</button>
            {link && <button className="small" onClick={() => void copy(link, 'Link copied. It opens this report.')}><Icon name="share" size={13} /> Copy link</button>}
            <span className="grow" />
            <button className="link small" onClick={reopen} title="Takes it back to a draft you can change and post again">Edit</button>
          </> : <>
            <span className="rv-progress" aria-label={`${confirmed} of ${report.goals.length} areas confirmed`}>
              <span className="small">{confirmed} of {report.goals.length} areas confirmed</span>
              <span className="rv-bar"><span style={{ width: `${report.goals.length ? (confirmed / report.goals.length) * 100 : 0}%` }} /></span>
            </span>
            <div className="segmented" role="group" aria-label="View">
              <button aria-pressed={mode === 'review'} onClick={() => setMode('review')}>Review</button>
              <button aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
            </div>
            <span className="grow" />
            {dirty && <button className="small" onClick={() => saveDraft(draft!, `Saved the draft of the weekly report for ${rangeLabel(week, end)}`)}>Save draft</button>}
            <button className="small primary" disabled={toConfirm.length > 0} onClick={post}
              title={toConfirm.length ? `Confirm every area first: ${toConfirm.map((g) => g.name).join(', ')}` : 'Posts it: then it can be downloaded, copied for Slack or shared by link'}>
              {toConfirm.length ? `Post report (${toConfirm.length} to confirm)` : 'Post report'}
            </button>
          </>}
          {note && <span className="rp-note" role="status">{note}</span>}
        </div>

        {reviewing ? reviewView : readerView}
      </div>
    </div>
  );
}
