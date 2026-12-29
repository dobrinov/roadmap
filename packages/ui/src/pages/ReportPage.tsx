import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  type AddedLine, type BriefDate, type Concern, type Curation, type Day, type Doc, type InitiativeLine, type Issue, type NoteKind, type ReportItem,
  type UpdateStatus,
  addSent, askWho, briefCounts, plainText, docToday, doneByArea, openFor, formatLong, goalReport, launchSnapshot, logOnlySummary, parse, rangeLabel, reopenReport, reportBrief, reportPeriods,
  reportHtml, reportPlain, reportPost, saveReview, shortDay,
  areaOverview, workMoved, type AreaLine, SHARE_SECTIONS, type ShareSection,
} from '@gantt/core';
import { Icon } from '../icons';
import { Linkify, pasteLink } from '../Linkify';
import type { Platform } from '../platform';
import { svgToPng } from '../export';

const SHARE_KEY = 'gantt:report-share-out';
import { reportSvg } from '../reportImage';

/**
 * A week's report, opened from Log › Reports: as short as it can be. What we did to move things forward; what is in
 * the way, asking leaders for help or just so they know; and the dates that changed. The rest stays in the log.
 *
 * Until it's posted it is a draft, shown with the review's controls: each line can be put in other words, left out or
 * added, and anything in the way can ask leaders for something. Posting records it (with every launch's date, so the
 * next report can say what moved) and lets it be downloaded, copied for Slack or shared by link. Edit takes it back.
 */

interface Draft {
  headline: string;
  summary: string;
  calls: Record<string, { status: UpdateStatus; message: string }>;
  /** Kept as they are: earlier reviews confirmed areas; the short report doesn't show them. */
  areas: Curation['areas'];
  suggest: Curation['suggest'];
  releases: Record<string, { status: UpdateStatus; why?: string }>;
  say: Record<string, string>;
  need: Record<string, string>;
  ask: Record<string, { to?: string; by?: string }>;
  kind: Record<string, NoteKind>;
  pick: Record<string, 'in' | 'out'>;
  added: AddedLine[];
}

function draftOf(lines: InitiativeLine[], headline = '', summary = '', cur: Curation = {}): Draft {
  return {
    headline, summary,
    calls: Object.fromEntries(lines.filter((l) => l.chosen).map((l) => [l.id, { status: l.status, message: l.message ?? '' }])),
    areas: cur.areas, suggest: cur.suggest, releases: { ...cur.releases }, say: { ...cur.say }, need: { ...cur.need }, ask: { ...cur.ask }, kind: { ...cur.kind }, pick: { ...cur.pick }, added: [...(cur.added ?? [])],
  };
}

function reviewOf(week: Day, d: Draft) {
  const statuses: Record<string, UpdateStatus> = {};
  const messages: Record<string, string> = {};
  for (const [id, c] of Object.entries(d.calls)) {
    statuses[id] = c.status;
    if (c.message.trim()) messages[id] = c.message.trim();
  }
  const clean = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).filter(([, t]) => t.trim()).map(([k, t]) => [k, t.trim()]));
  const say = clean(d.say);
  // An empty ask is kept: it says there is none, even when the log has one.
  const need = Object.fromEntries(Object.entries(d.need).map(([k, t]) => [k, t.trim()]));
  const added = d.added.filter((a) => a.text.trim());
  // Who is asked and by when, for the lines that ask for something.
  const ask: Record<string, { to?: string; by?: string }> = {};
  for (const [k, a] of Object.entries(d.ask)) {
    const to = a.to?.trim();
    const by = a.by?.trim();
    if (need[k] && (to || by)) ask[k] = { ...(to ? { to } : {}), ...(by ? { by } : {}) };
  }
  return {
    week, statuses, messages, ...(d.headline.trim() ? { headline: d.headline.trim() } : {}), ...(d.summary.trim() ? { summary: d.summary.trim() } : {}),
    ...(d.areas && Object.keys(d.areas).length ? { areas: d.areas } : {}), ...(d.suggest && Object.keys(d.suggest).length ? { suggest: d.suggest } : {}),
    ...(Object.keys(d.releases).length ? { releases: d.releases } : {}),
    ...(Object.keys(say).length ? { say } : {}), ...(Object.keys(need).length ? { need } : {}),
    ...(Object.keys(ask).length ? { ask } : {}), ...(Object.keys(d.kind).length ? { kind: d.kind } : {}),
    ...(Object.keys(d.pick).length ? { pick: d.pick } : {}), ...(added.length ? { added } : {}),
  };
}

const DONE_KINDS: Array<{ kind: NoteKind; label: string }> = [{ kind: 'delivered', label: 'Done' }, { kind: 'decided', label: 'Decided' }];
const WAY_KINDS: Array<{ kind: NoteKind; label: string }> = [
  { kind: 'problem', label: 'Blocked' }, { kind: 'risk', label: 'Risk' }, { kind: 'waiting', label: 'Waiting' }, { kind: 'unclear', label: 'Unclear' },
];
const STATE_NAMES: Record<UpdateStatus, string> = { 'at-risk': 'At risk', watch: 'Watch', 'on-track': 'On track', done: 'Done' };
const STATE_RANK: UpdateStatus[] = ['at-risk', 'watch', 'on-track', 'done'];
/** A light that's worse than the one before it. */
const worse = (now: UpdateStatus, was: UpdateStatus) => STATE_RANK.indexOf(now) < STATE_RANK.indexOf(was);
/** A raised hand: what asks leaders for help, without the alarm of red. */
const HelpIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M18 11V6a2 2 0 0 0-4 0v5" /><path d="M14 10V4a2 2 0 0 0-4 0v6" /><path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
  </svg>
);
const TAG: Record<string, { label: string; tone: string }> = {
  problem: { label: 'Blocked', tone: 'amber' }, risk: { label: 'Risk', tone: 'amber' }, waiting: { label: 'Waiting', tone: 'blue' }, unclear: { label: 'Unclear', tone: 'grey' },
};

export function ReportPage({ doc, issues, path, platform, font, logo, startWeek, commit, onClose }: {
  doc: Doc; issues: Issue[]; path: string; platform: Platform; font: string; logo?: string | null;
  /** The week to open (its Monday): the latest report when left out. */
  startWeek?: Day;
  /** Changes the plan: saves the review, posts the report or takes it back to a draft. */
  commit: (text: string, message: string) => void;
  onClose: () => void;
}) {
  const today = docToday(doc);
  // The reports, newest first: the latest runs from the last posted one, so a week without a report goes into it.
  const periods = useMemo(() => reportPeriods(today, doc), [doc, today]);
  const latest = periods[0]!.week;
  // A week inside a longer report opens that report.
  const periodAt = (w: Day) => periods.find((p) => p.week <= w && w <= p.end) ?? periods.find((p) => p.week === w);
  const [week, setWeekRaw] = useState<Day>(startWeek !== undefined && startWeek <= latest + 6 ? periodAt(startWeek)?.week ?? startWeek : latest);
  const [note, setNoteMsg] = useState<string | null>(null);
  const flash = (m: string) => { setNoteMsg(m); setTimeout(() => setNoteMsg(null), 2800); };
  const { end } = periods.find((p) => p.week === week) ?? { end: week + 6 };
  const at = periods.findIndex((p) => p.week === week);
  const saved = useMemo(() => goalReport(doc, week, issues, end), [doc, week, issues, end]);
  const posted = saved.sentOn !== undefined;

  // The review: what's saved in the plan, plus what the person changed since. The draft stays after a save: the plan
  // may take a moment to catch up, and the next change builds on it.
  const [changed, setChanged] = useState<Draft | null>(null);
  const base = useMemo(() => (posted ? null : draftOf(saved.goals.flatMap((g) => g.initiatives), saved.headline, saved.summary, saved.curation)), [posted, saved]);
  const draft = changed ?? base;
  const dirty = !!changed && !!base && JSON.stringify(reviewOf(week, changed)) !== JSON.stringify(reviewOf(week, base));
  const setDraft = (d: Draft) => setChanged(d);
  const previewDoc = useMemo(() => (changed && !posted ? parse(saveReview(doc, reviewOf(week, changed))) : null), [doc, changed, week, posted]);
  const report = useMemo(() => (previewDoc ? goalReport(previewDoc, week, issues, end) : saved), [previewDoc, saved, week, issues, end]);
  const [mode, setMode] = useState<'review' | 'preview'>('review');
  const reviewing = !posted && mode === 'review';
  const setWeek = (w: Day) => { setWeekRaw(w); setChanged(null); };
  const saveDraft = () => {
    if (!draft) return;
    commit(saveReview(doc, reviewOf(week, draft)), `Saved the draft of the weekly report for ${rangeLabel(week, end)}`);
    flash('Saved. Everyone with the link sees the draft.');
  };

  const brief = useMemo(() => reportBrief(report), [report]);
  const counts = briefCounts(brief);

  // ── Curating: a line in other words, in or out, added, or asking for help. The log stays as it is. ──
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

  // Adding a line: what kind, what it's about (an initiative, or a whole area), and the words.
  const [adding, setAdding] = useState<{ section: 'done' | 'way'; kind: NoteKind; about: string; text: string } | null>(null);
  const aboutOptions = doc.visions.map((v) => (
    <optgroup key={v.id} label={v.title}>
      <option value={v.id}>{v.title} (the whole area)</option>
      {doc.initiatives.filter((i) => i.visionId === v.id).map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
    </optgroup>
  ));
  const addLine = () => {
    if (!draft || !adding?.text.trim()) return;
    setDraft({ ...draft, added: [...draft.added, { kind: adding.kind, about: adding.about, text: adding.text.trim() }] });
    setAdding(null);
  };
  const addForm = (section: 'done' | 'way') => reviewing && (adding?.section === section ? (
    <div className="rp-add">
      <select aria-label="Kind" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as NoteKind })}>
        {(section === 'done' ? DONE_KINDS : WAY_KINDS).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
      </select>
      <select aria-label="About" value={adding.about} onChange={(e) => setAdding({ ...adding, about: e.target.value })}>{aboutOptions}</select>
      <input className="grow" autoFocus value={adding.text} maxLength={300} placeholder="What leaders should read" aria-label="Line"
        onChange={(e) => setAdding({ ...adding, text: e.target.value })} onPaste={(e) => pasteLink(e, (text) => setAdding({ ...adding, text }))}
        onKeyDown={(e) => { if (e.key === 'Enter') addLine(); if (e.key === 'Escape') setAdding(null); }} />
      <button className="small" onClick={() => setAdding(null)}>Cancel</button>
      <button className="small primary" disabled={!adding.text.trim()} onClick={addLine}>Add</button>
    </div>
  ) : (
    <button className="link small rb-add-open" onClick={() => setAdding({ section, kind: section === 'done' ? 'delivered' : 'risk', about: doc.visions[0]?.id ?? '', text: '' })}>
      <Icon name="plus" size={12} /> Add a line
    </button>
  ));

  /** What a line is told as: done or decided, or how it is in the way. The log keeps its own kind. */
  const setKind = (it: ReportItem, k: NoteKind) => {
    if (!draft) return;
    if (it.added !== undefined) { setAdded(it.added, { ...draft.added[it.added]!, kind: k }); return; }
    setDraft({ ...draft, kind: { ...draft.kind, [it.ref]: k } });
  };
  /** Rephrase and Leave out (or Remove, for a line the review added), and what kind of line it is. */
  const controls = (it: ReportItem) => reviewing && editing?.ref !== it.ref && (
    <span className="rp-curate">
      {it.kind !== 'moved' && it.kind !== 'reached' && (
        <select className="rb-kind" aria-label="Tell it as" title="Tell it as" value={it.kind} onChange={(e) => setKind(it, e.target.value as NoteKind)}>
          {[...DONE_KINDS, ...WAY_KINDS].map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          {it.kind === 'happened' && <option value="happened">Note</option>}
        </select>
      )}
      <button className="small" onClick={() => setEditing({ ref: it.ref, text: it.text })}>Rephrase</button>
      {it.added !== undefined
        ? <button className="small" onClick={() => setAdded(it.added!, null)}>Remove</button>
        : <button className="small" onClick={() => pick(it.ref, 'out')} title="Leave it out of the report; it stays in the log">Leave out</button>}
    </span>
  );
  const itemEditor = (it: ReportItem) => it.added !== undefined
    ? editor(it.ref, '', (t) => (t.trim() ? setAdded(it.added!, { ...draft!.added[it.added!]!, text: t.trim() }) : setAdded(it.added!, null)))
    : editor(it.ref, it.logged ?? it.text, (t) => sayIt(it.ref, t, it.logged ?? it.text));
  const [openItem, setOpenItem] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setOpenItem((o) => ({ ...o, [key]: !o[key] }));
  /** The context of a line, a click away: the summary and the discussions or documents it came from. */
  const context = (it: ReportItem) => {
    if (!it.context && !it.sources.length) return null;
    const isOpen = !!openItem[it.key];
    return <>
      <button className="link small rb-context" aria-expanded={isOpen} onClick={() => toggle(it.key)}>{isOpen ? 'Hide context' : 'Context'}</button>
      {isOpen && (
        <div className="rp-context">
          {it.context && <p><Linkify text={it.context} /></p>}
          <div className="rp-sources">
            {it.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><Icon name="open" size={12} /> {s.label || s.url}</a>)}
          </div>
        </div>
      )}
    </>;
  };
  const rephrased = (it: ReportItem) => reviewing && it.logged && editing?.ref !== it.ref && <span className="rb-logged">Rephrased. In the log: <Linkify text={it.logged} /></span>;

  // ── 1. What we did ──
  // An area once, and each thing it did under it.
  const doneRow = ({ area, items }: { area: string; items: ReportItem[] }) => (
    <li className="rb-row" key={area}>
      <span className="rb-area">{area}</span>
      <div className="rb-body rb-things">
        {items.map((item) => (
          <div className="rb-thing" key={item.key}>
            <div className="rb-line">
              <span className="rb-text">{item.kind === 'decided' && <b>Decided: </b>}<Linkify text={item.text} /></span>
              {controls(item)}
            </div>
            {itemEditor(item)}
            {rephrased(item)}
            {context(item)}
          </div>
        ))}
      </div>
    </li>
  );

  // ── 2. In the way: asking for help, or just so they know ──
  /** What leaders are asked for: empty means it is just so they know. */
  const askEditor = (c: Concern) => {
    if (!reviewing || !draft || c.item.added !== undefined) return null;
    const ref = c.item.ref;
    const value = draft.need[ref] ?? c.item.need ?? '';
    const set = (v: string) => setDraft({ ...draft, need: { ...draft.need, [ref]: v } });
    const ask = draft.ask[ref] ?? { to: c.item.askTo, by: c.item.askBy };
    const setAsk = (a: { to?: string; by?: string }) => setDraft({ ...draft, need: { ...draft.need, [ref]: value }, ask: { ...draft.ask, [ref]: { ...ask, ...a } } });
    return (
      <div className="rb-ask-edit">
        <label className="rb-ask-what">
          <span>Ask leaders for</span>
          <input value={value} maxLength={200} placeholder="Nothing: it’s just so they know" aria-label={`${c.area}: what leaders are asked for`}
            onChange={(e) => set(e.target.value)} onPaste={(e) => pasteLink(e, set)} />
        </label>
        {value.trim() && <>
          <label><span>Who</span><input value={ask.to ?? ''} maxLength={40} placeholder="e.g. CTO" aria-label="Who is asked" onChange={(e) => setAsk({ to: e.target.value })} /></label>
          <label><span>By</span><input value={ask.by ?? ''} maxLength={30} placeholder="e.g. Fri 18 Dec" aria-label="By when" onChange={(e) => setAsk({ by: e.target.value })} /></label>
        </>}
      </div>
    );
  };
  const since = (c: Concern) => (c.isNew ? 'new' : `since ${shortDay(c.item.on)}`);
  /** How long it has been in the way, louder the longer it gets. */
  const age = (c: Concern) => {
    const open = openFor(c);
    return open ? <span className={`rb-age${c.days >= 7 ? ' long' : ''}`}>{open[0]!.toUpperCase() + open.slice(1)}</span> : <span className="rb-since">{since(c)}</span>;
  };
  const helpCard = (c: Concern) => (
    <article className="rb-help" key={c.item.key}>
      <div className="rb-line">
        <span className="rb-tags"><span className="rb-tag help"><HelpIcon />We need your help</span><span className="rb-meta">{c.area}</span>{age(c)}</span>
        {controls(c.item)}
      </div>
      <p className="rb-text"><Linkify text={c.item.text} /></p>
      {itemEditor(c.item)}
      {reviewing ? askEditor(c) : <p className="rb-ask"><b>Ask{askWho(c.item) ? ` (${askWho(c.item)})` : ''}:</b> <Linkify text={c.item.need!} /></p>}
      {rephrased(c.item)}
      {context(c.item)}
    </article>
  );
  const fyiRow = (c: Concern) => {
    const tag = TAG[c.item.kind] ?? TAG.risk!;
    return (
      <li className="rb-row" key={c.item.key}>
        <span className={`rb-tag ${tag.tone}`}>{tag.label}</span>
        <div className="rb-body">
          <div className="rb-line">
            <span className="rb-text"><b>{c.area}.</b> <Linkify text={c.item.text} /> {age(c)}</span>
            {controls(c.item)}
          </div>
          {itemEditor(c.item)}
          {askEditor(c)}
          {rephrased(c.item)}
          {context(c.item)}
        </div>
      </li>
    );
  };

  // ── 3. Dates that changed: what, was, now and why ──
  const setLaunchWhy = (id: string, why: string, status: UpdateStatus) => {
    if (!draft) return;
    setDraft({ ...draft, releases: { ...draft.releases, [id]: { status: draft.releases[id]?.status ?? status, why } } });
    setEditing(null);
  };
  const dateRow = (d: BriefDate, out = false) => {
    const key = d.ref ?? `launch:${d.launchId}`;
    const release = d.launchId ? report.releases.find((r) => r.id === d.launchId) : undefined;
    const isOpen = !!openItem[d.key];
    const slip = !!d.launchId && d.tone === 'later';
    return (
      <tr key={d.key} className={`${slip ? 'rb-slip' : ''}${out ? ' rb-out' : ''}`}>
        <td className="rb-what">
          {d.changes && d.changes.length > 1
            ? <button className="link" aria-expanded={isOpen} onClick={() => toggle(d.key)}>{d.what}</button>
            : d.what}
          {isOpen && d.changes && <ul className="rb-changes">{d.changes.map((c) => <li key={c.key}>{c.title}: <s>{c.from}</s> → {c.to}</li>)}</ul>}
        </td>
        <td className="rb-was">{d.was && <s>{d.was}</s>}</td>
        <td className={`rb-now${slip ? ' late' : ''}`}>{d.now ?? d.shift}</td>
        <td className="rb-why">
          {editing?.ref === key
            ? editor(key, d.logged ?? d.why, (t) => (d.launchId ? setLaunchWhy(d.launchId, t.trim(), release?.status ?? 'watch') : sayIt(key, t, d.logged ?? d.why)))
            : <Linkify text={d.why} />}
          {reviewing && editing?.ref !== key && (
            <span className="rp-curate">
              {!out && <button className="small" onClick={() => setEditing({ ref: key, text: d.why })}>Rephrase</button>}
              {d.ref && <button className="small" onClick={() => pick(d.ref!, out ? 'in' : 'out')}>{out ? 'Put in' : 'Leave out'}</button>}
            </span>
          )}
        </td>
      </tr>
    );
  };
  const droppedDates: BriefDate[] = reviewing ? report.droppedDates.map((g) => ({
    key: g.key, ref: g.ref, what: g.what, shift: g.shift, tone: g.tone, why: g.reason ?? '', changes: g.changes,
    ...(g.changes.length === 1 ? { was: g.changes[0]!.from, now: g.changes[0]!.to } : {}),
  })) : [];

  // ── Sharing, once posted: a picture, text for Slack, and a link that opens this week's report ──
  const link = platform.planLink?.(path, { page: 'report', week }) ?? null;
  const fileName = `${doc.title ?? 'Plan'} weekly report ${rangeLabel(week, end)}`;
  // Which sections the picture and the Slack text carry; remembered for next time.
  const [shareOut, setShareOutRaw] = useState<ShareSection[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(SHARE_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is ShareSection => SHARE_SECTIONS.some((s) => s.id === x)) : []; } catch { return []; }
  });
  const setShareOut = (v: ShareSection[]) => { setShareOutRaw(v); try { localStorage.setItem(SHARE_KEY, JSON.stringify(v)); } catch { /* not remembered */ } };
  const shareBrief = reportBrief(report);
  const shareable = SHARE_SECTIONS.filter((s) => (s.id === 'help' ? shareBrief.help.length : s.id === 'fyi' ? shareBrief.fyi.length : true));
  const sections = SHARE_SECTIONS.map((s) => s.id).filter((id) => !shareOut.includes(id));
  // Share: the sections to include and every way to share, in one menu that closes on a click outside it.
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shareOpen) return;
    const away = (e: PointerEvent) => { if (!shareRef.current?.contains(e.target as Node)) setShareOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [shareOpen]);
  const savePicture = async () => {
    try { if (await platform.saveExport(`${fileName}.png`, 'png', await svgToPng(reportSvg(doc, report, { font, brand: doc.brand.name, logo, sections }), 2))) flash('Picture saved'); } catch { flash('Couldn’t make the picture'); }
  };
  const copy = async (s: string, done: string) => {
    try { await navigator.clipboard.writeText(s); flash(done); } catch { flash('Couldn’t copy'); }
  };
  /** Rich text for Slack's message box (bold, links, lists), with plain words for places that take none. */
  const copyRich = async (html: string, plain: string, done: string) => {
    try {
      if (typeof ClipboardItem === 'undefined') throw new Error('no rich clipboard');
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
      flash(done);
    } catch { void copy(plain, done); }
  };
  const replyOpts = link ? { link, sections } : { sections };
  const post = () => {
    if (!draft) return;
    commit(addSent(doc, { ...reviewOf(week, draft), ...(end !== week + 6 ? { until: end } : {}), on: today, launches: launchSnapshot(doc) }), `Posted the weekly report for ${rangeLabel(week, end)}`);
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

  // ── High level first: each section is one line until it is opened; each line's context opens on its own. The review
  // shows everything. ──
  const [openSec, setOpenSec] = useState<Record<string, boolean>>({});
  const opened = (k: string) => reviewing || !!openSec[k];
  const head = (k: string, title: string, summary: ReactNode) => (
    reviewing ? <h2 id={`rb-${k}`} className="rb-h">{title}</h2> : (
      <h2 id={`rb-${k}`} className="rb-h rb-h-toggle">
        <button className="rb-sec" aria-expanded={opened(k)} onClick={() => setOpenSec((o) => ({ ...o, [k]: !o[k] }))}>
          <span className="rb-chev" aria-hidden><Icon name="right" size={12} /></span>
          <span className="rb-sec-title">{title}</span>
          {!opened(k) && <span className="rb-sec-sum">{summary}</span>}
        </button>
      </h2>
    )
  );
  const areas = doneByArea(brief);
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const doneSummary = brief.done.length
    ? `${brief.done.length} ${brief.done.length === 1 ? 'thing' : 'things'}: ${list(areas.map((a) => a.items.length > 1 ? `${a.area} (${a.items.length})` : a.area))}`
    : 'Nothing delivered or decided';
  const waySummary = !brief.help.length && !brief.fyi.length ? 'Nothing in the way'
    : [brief.help.length ? `${brief.help.length} ${brief.help.length === 1 ? 'needs' : 'need'} your help` : '',
      brief.fyi.length ? `${brief.fyi.length} to know about: ${list([...new Set(brief.fyi.map((c) => c.area))])}` : ''].filter(Boolean).join(' · ');
  const launchMoves = brief.dates.filter((d) => d.launchId);
  const areaLines = areaOverview(report);
  const moved = workMoved(report);
  const areaRow = (a: AreaLine) => (
    <div className="rb-area" key={a.id}>
      <span className="rb-area-name">{a.name}</span>
      <span className="rb-state-cell">
        <span className={`rb-state ${a.status}`}><span className="rb-state-dot" aria-hidden />{STATE_NAMES[a.status]}</span>
        {/* Its light changed since the last posted report: what it was, and which way. */}
        {a.was && <span className={`rb-was ${worse(a.status, a.was) ? 'worse' : 'better'}`}>{worse(a.status, a.was) ? '↓' : '↑'} was {STATE_NAMES[a.was].toLowerCase()}</span>}
      </span>
      <span className="rb-area-next">{a.next ? <><b>{a.next.date}</b> <span className="faint">{a.next.title}</span></> : <span className="faint">None planned</span>}</span>
      <span className="rb-area-why"><Linkify text={a.why} /></span>
    </div>
  );
  const datesSummary = !brief.dates.length ? [brief.kept.length ? 'Every launch holds' : 'No dates changed', moved.length ? `${moved.length} phases of work moved` : ''].filter(Boolean).join(' · ')
    : [launchMoves.length ? launchMoves.map((d) => `${d.what} ${d.was} → ${d.now}`).join(' · ') : 'No launch moved',
      brief.dates.length > launchMoves.length ? `${brief.dates.length - launchMoves.length} more for work the launches wait on` : '',
      brief.kept.length ? `${brief.kept.length} other launches hold` : '', moved.length ? `${moved.length} phases of work moved` : ''].filter(Boolean).join(' · ');
  /** Needs your help, in one line: where, and the ask. */
  const helpBrief = (c: Concern) => (
    <button key={c.item.key} className="rb-help-brief" onClick={() => setOpenSec((o) => ({ ...o, way: true }))} title="Show the details">
      <span className="rb-tag help"><HelpIcon />We need your help</span>
      <span className="rb-help-brief-text"><b>{c.area}:</b> {plainText(c.item.need!)}{askWho(c.item) ? ` (${askWho(c.item)})` : ''}</span>
      {openFor(c) && <span className={`rb-age${c.days >= 7 ? ' long' : ''}`}>{openFor(c)}</span>}
    </button>
  );

  const more = logOnlySummary(report);
  const [showLog, setShowLog] = useState(false);

  return (
    <div className="page report-page">
      <div className="rp-col rb">
        <header className="rp-head">
          <div className="rp-title">
            <span className="rp-eyebrow">{doc.title ? `${doc.title} · ` : ''}{end - week > 6 ? `Report for ${Math.round((end - week + 1) / 7)} weeks` : 'Weekly report'}{posted ? '' : ' · Draft'}</span>
            <h1>{rangeLabel(week, end)}</h1>
          </div>
          <div className="rp-head-actions">
            <div className="segmented" role="group" aria-label="Week">
              <button aria-label="Report before" disabled={dirty || at < 0 || at >= periods.length - 1} onClick={() => setWeek(periods[at + 1]!.week)}><Icon name="left" size={12} /></button>
              <button aria-pressed={week === latest} disabled={dirty} onClick={() => setWeek(latest)}>Latest</button>
              <button aria-label="Report after" disabled={dirty || at <= 0} onClick={() => setWeek(periods[at - 1]!.week)}><Icon name="right" size={12} /></button>
            </div>
            <button className="icon-btn rp-close" aria-label="Close" data-tip="Close (Esc)" onClick={onClose} autoFocus><Icon name="close" size={16} /></button>
          </div>
        </header>

        <div className="rp-share" role="group" aria-label={posted ? 'Share the report' : 'Post the report'}>
          {posted ? <>
            <span className="rp-posted"><Icon name="check" size={12} /> Posted {formatLong(report.sentOn!)}</span>
            <span className="grow" />
            <button className="link small" onClick={reopen} title="Takes it back to a draft you can change and post again">Edit</button>
            <div className="menu-anchor" ref={shareRef}>
              <button className="small primary" aria-haspopup="menu" aria-expanded={shareOpen} onClick={() => setShareOpen((o) => !o)}><Icon name="share" size={13} /> Share</button>
              {shareOpen && (
                <div className="menu rp-share-menu" role="menu" aria-label="Share the report" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setShareOpen(false); } }}>
                  <div className="menu-h">Include</div>
                  {shareable.map((s) => {
                    const on = !shareOut.includes(s.id);
                    return (
                      <button key={s.id} className="menu-item" role="menuitemcheckbox" aria-checked={on}
                        onClick={() => setShareOut(on ? [...shareOut, s.id] : shareOut.filter((x) => x !== s.id))}>
                        <span className="rp-check" aria-hidden>{on && <Icon name="check" size={12} />}</span>{s.name}
                      </button>
                    );
                  })}
                  <div className="menu-sep" />
                  <button className="menu-item" role="menuitem" onClick={() => { setShareOpen(false); void savePicture(); }}><Icon name="image" size={14} /> Download picture</button>
                  <button className="menu-item" role="menuitem" title="The plan's name and the link. Attach the picture to it." onClick={() => { setShareOpen(false); void copyRich(`<p><b>${(doc.title ?? 'Plan').toUpperCase().replace(/[<&]/g, '')}</b>${link ? `<br>Full report: <a href="${link}">${link}</a>` : ''}</p>`, reportPost(doc, link ? { link } : {}).replace(/\*/g, ''), 'Post copied. Paste it, attach the picture, then copy the reply for its thread.'); }}><Icon name="copy" size={14} /> Copy Slack post</button>
                  <button className="menu-item" role="menuitem" title="The report, for a reply in the post's thread" onClick={() => { setShareOpen(false); void copyRich(reportHtml(report, replyOpts), reportPlain(report, replyOpts), 'Reply copied. Paste it in the post\u2019s thread.'); }}><Icon name="copy" size={14} /> Copy Slack thread reply</button>
                  {link && <button className="menu-item" role="menuitem" onClick={() => { setShareOpen(false); void copy(link, 'Link copied. It opens this report.'); }}><Icon name="share" size={14} /> Copy link</button>}
                </div>
              )}
            </div>
          </> : <>
            <div className="segmented" role="group" aria-label="View">
              <button aria-pressed={mode === 'review'} onClick={() => setMode('review')}>Review</button>
              <button aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
            </div>
            <span className="small muted">{reviewing ? 'Rephrase, leave out or add lines. The log stays as it is.' : 'What leaders will see.'}</span>
            <span className="grow" />
            {dirty && <button className="small" onClick={saveDraft}>Save draft</button>}
            <button className="small primary" onClick={post} title="Posts it: then it can be downloaded, copied for Slack or shared by link">Post report</button>
          </>}
          {note && <span className="rp-note" role="status">{note}</span>}
        </div>

        <section className="rb-top" aria-label="Summary">
          {reviewing && draft ? <>
            <label className="rp-field">Headline
              <input value={draft.headline} maxLength={140} placeholder="One line: what leaders most need to hear" onChange={(e) => setDraft({ ...draft, headline: e.target.value })} />
            </label>
            <label className="rp-field">Summary <span className="faint">(optional)</span>
              <textarea rows={2} value={draft.summary} maxLength={600} placeholder="A sentence or two, only if the headline needs it" onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                onPaste={(e) => pasteLink(e, (summary) => setDraft({ ...draft, summary }))} />
            </label>
          </> : <>
            {report.headline && <h2 className="rb-headline">{report.headline}</h2>}
            {report.summary && <p className="rb-summary"><Linkify text={report.summary} /></p>}
          </>}
          {reviewing && counts.length > 0 && <div className="rb-counts">{counts.map((c) => <span key={c} className={`rb-count${c.includes('help') ? ' red' : ''}`}>{c}</span>)}</div>}
        </section>

        {areaLines.length > 0 && (
          <section aria-label="Areas" className="rb-areas">
            <div className="rb-area rb-area-head" aria-hidden><span>Area</span><span>State</span><span>Next launch</span><span>Where we are</span></div>
            {areaLines.map(areaRow)}
          </section>
        )}

        <section aria-labelledby="rb-done">
          {head('done', 'What we did', doneSummary)}
          {opened('done') && <>
            {brief.done.length ? <ul className="rb-list">{doneByArea(brief).map(doneRow)}</ul> : <p className="rb-empty">Nothing delivered or decided this week.</p>}
            {addForm('done')}
          </>}
        </section>

        <section aria-labelledby="rb-way">
          {head('way', 'In the way', waySummary)}
          {!brief.help.length && !brief.fyi.length && opened('way') && <p className="rb-empty">Nothing in the way this week.</p>}
          {/* What asks leaders for help is shown even with the section closed: it is why they read the report. */}
          {opened('way') ? brief.help.map(helpCard) : brief.help.map(helpBrief)}
          {opened('way') && <>
            {brief.fyi.length > 0 && <>
              {brief.help.length > 0 && <h3 className="rb-sub">To know about</h3>}
              <ul className="rb-list">{brief.fyi.map(fyiRow)}</ul>
            </>}
            {addForm('way')}
          </>}
        </section>

        <section aria-labelledby="rb-dates">
          {head('dates', 'Launch dates', datesSummary)}
          {opened('dates') && <>
            {brief.dates.length || droppedDates.length || brief.kept.length ? (
              <table className="rb-table">
                <thead><tr><th>What</th><th>Was</th><th>Now</th><th>Why</th></tr></thead>
                <tbody>
                  {brief.dates.map((d) => dateRow(d))}{droppedDates.map((d) => dateRow(d, true))}
                  {brief.kept.map((r) => <tr key={`kept:${r.id}`} className="rb-held"><td className="rb-what">{r.title}</td><td className="rb-was" /><td className="rb-now">{r.date}</td><td className="rb-why">Holds</td></tr>)}
                </tbody>
              </table>
            ) : <p className="rb-empty">No dates changed.</p>}
            {moved.length > 0 && (
              <div className="rb-moved">
                <button className="link small" aria-expanded={!!openItem['work-moved']} onClick={() => toggle('work-moved')}>
                  {moved.length === 1 ? '1 phase of work' : `${moved.length} phases of work`} also moved without moving a launch.
                </button>
                {openItem['work-moved'] && <ul className="rb-changes">{moved.map((m) => <li key={m.key}>{m.what}: {m.from && <><s>{m.from}</s> → </>}{m.to} <span className="faint">({m.shift.toLowerCase()})</span></li>)}</ul>}
              </div>
            )}
          </>}
        </section>

        {more && (
          <footer className="rb-log">
            <button className="link small" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>{more} {showLog ? 'Hide them.' : reviewing ? 'Show them, to put one in.' : 'Show them.'}</button>
            {showLog && report.logOnly.length > 0 && (
              <ul className="rb-list rb-logonly">
                {report.logOnly.map(({ goal, item }) => (
                  <li className="rb-row" key={item.key}>
                    <span className="rb-area">{goal}</span>
                    <div className="rb-body"><div className="rb-line">
                      <span className="rb-text">{item.move ? `${item.move.what}: ${item.move.from ? `${item.move.from} → ` : ''}${item.move.to}` : <Linkify text={item.text} />}</span>
                      {reviewing && <span className="rp-curate"><button className="small" onClick={() => pick(item.ref, 'in')}>Put in</button></span>}
                    </div></div>
                  </li>
                ))}
              </ul>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}
