import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Doc, type Grouping, type Issue, type UpdateDraft, type UpdateItem, type UpdateSection, type UpdateStatus, type WeekEntry,
  OTHER_SECTION, STATUSES, STATUS_NAMES, addSent, docToday, draftUpdate, formatLong, groupItems, lastSentBefore, readSent, readTeam,
  updateText, usedKeys, weekEntries, weekLabel, weekOf,
} from '@gantt/core';
import type { Platform } from '../platform';
import { svgToPng } from '../export';
import { updateSvg } from '../updateImage';
import { Icon } from '../icons';
import { nameOf } from './people';

const KIND_LABEL: Record<string, string> = {
  delivered: 'Delivered', problem: 'Problem', risk: 'Risk', happened: 'Happened', decided: 'Decision', moved: 'Date moved', reached: 'Milestone reached',
};

/** The draft of a week's update is kept on this computer until it's sent (the plan only records what was sent). */
const draftKey = (path: string, week: number) => `roadmap:update:${path}:${week}`;
export function loadDraft(path: string, week: number): UpdateDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(path, week)) ?? 'null') as UpdateDraft | null;
    return d && d.week === week && Array.isArray(d.sections) && Array.isArray(d.asks) ? d : null;
  } catch { return null; }
}
function saveDraft(path: string, d: UpdateDraft) {
  try { localStorage.setItem(draftKey(path, d.week), JSON.stringify(d)); } catch { /* storage blocked: the draft lasts this session */ }
}
function dropDraft(path: string, week: number) {
  try { localStorage.removeItem(draftKey(path, week)); } catch { /* nothing to drop */ }
}

let ownSeq = 0;
const ownKey = () => `own:${Date.now().toString(36)}${(ownSeq++).toString(36)}`;

interface Message { who: 'you' | 'claude'; text: string; proposal?: UpdateDraft; state?: 'pending' | 'applied' | 'discarded' | 'error' }

/**
 * Builds the weekly update from the work log: pick what goes in, edit every line, group and order it, set each
 * initiative's status, and ask Claude for help. Then copy it as text, save it as a picture, and mark it sent.
 */
export function UpdatePage({ doc, path, platform, issues, connected, font, logo, startWeek, commit, onOpenLog, onClose, onConnectClaude }: {
  doc: Doc; path: string; platform: Platform; issues: Issue[]; connected: boolean; font: string; logo: string | null;
  /** The week to open (this week when left out). */
  startWeek?: number;
  onClose: () => void;
  commit: (text: string, message: string) => void;
  onOpenLog: () => void;
  onConnectClaude: () => void;
}) {
  const today = docToday(doc);
  const [week, setWeek] = useState(() => startWeek ?? weekOf(today));
  const entries = useMemo(() => weekEntries(doc, week), [doc, week]);
  const byKey = useMemo(() => new Map(entries.map((e) => [e.key, e] as const)), [entries]);
  const team = useMemo(() => readTeam(doc), [doc]);
  const [draft, setDraftState] = useState<UpdateDraft>(() => loadDraft(path, week) ?? draftUpdate(doc, week, entries, issues));
  const [messages, setMessages] = useState<Message[]>([]);
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(null), 2600); };
  const firstWeek = useRef(true);

  // Another week: its own draft.
  useEffect(() => {
    if (firstWeek.current) { firstWeek.current = false; return; }
    setDraftState(loadDraft(path, week) ?? draftUpdate(doc, week, weekEntries(doc, week), issues));
    setMessages([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, path]);

  const setDraft = (d: UpdateDraft) => { setDraftState(d); saveDraft(path, d); };
  const edit = (patch: Partial<UpdateDraft>) => setDraft({ ...draft, ...patch });
  const setSections = (sections: UpdateSection[], custom = true) => setDraft({ ...draft, sections, grouping: custom ? 'custom' : draft.grouping });

  const used = usedKeys(draft);
  const was = lastSentBefore(doc, week)?.statuses ?? {};
  const sentThisWeek = readSent(doc).filter((s) => s.on >= week && s.on <= week + 6).sort((a, b) => b.on - a.on)[0];
  const isThisWeek = week === weekOf(today);

  // ── Changing the draft ─────────────────────────────────────────────────────
  const regroup = (by: Exclude<Grouping, 'custom'>) => {
    const sections = groupItems(doc, draft.sections.flatMap((s) => s.items), entries, by, draft.sections);
    setDraft({ ...draft, sections, grouping: by === 'timeline' ? 'custom' : by, statuses: withStatuses(sections) });
  };
  /** Initiatives that got a section keep the status they had (or a suggested one). */
  const withStatuses = (sections: UpdateSection[]) => {
    const next = { ...draft.statuses };
    for (const s of sections) if (s.initiativeId && !next[s.initiativeId]) next[s.initiativeId] = draftUpdate(doc, week, entries, issues).statuses[s.initiativeId] ?? was[s.initiativeId] ?? 'on-track';
    return next;
  };
  const add = (e: WeekEntry) => {
    const item: UpdateItem = { key: e.key, text: e.text };
    // Where it would go if the update were grouped as it is now.
    const by = draft.grouping === 'kind' ? 'kind' : 'initiative';
    const home = groupItems(doc, [item], entries, by)[0]!;
    const sections = draft.sections.slice();
    const at = sections.findIndex((s) => s.id === home.id);
    if (at >= 0) sections[at] = { ...sections[at]!, items: [...sections[at]!.items, item] };
    else if (home.id === 'other' || !sections.length) sections.push(home);
    else {
      // A new initiative section goes before the off-roadmap one.
      const other = sections.findIndex((s) => s.id === 'other');
      sections.splice(other >= 0 ? other : sections.length, 0, home);
    }
    setDraft({ ...draft, sections, statuses: withStatuses(sections) });
  };
  const remove = (key: string) => setSections(draft.sections.map((s) => ({ ...s, items: s.items.filter((i) => i.key !== key) })), false);
  const setItem = (si: number, ii: number, text: string) => {
    const sections = draft.sections.slice();
    const items = sections[si]!.items.slice();
    items[ii] = { ...items[ii]!, text };
    sections[si] = { ...sections[si]!, items };
    setSections(sections, false);
  };
  /** Up or down; past the first or last line of a section, into the one next to it. */
  const moveItem = (si: number, ii: number, dir: -1 | 1) => {
    const sections = draft.sections.map((s) => ({ ...s, items: s.items.slice() }));
    const sec = sections[si]!;
    const target = ii + dir;
    if (target >= 0 && target < sec.items.length) {
      [sec.items[ii], sec.items[target]] = [sec.items[target]!, sec.items[ii]!];
    } else {
      const next = sections[si + dir];
      if (!next) return;
      const [it] = sec.items.splice(ii, 1);
      if (dir < 0) next.items.push(it!); else next.items.unshift(it!);
    }
    setSections(sections);
  };
  const moveSection = (si: number, dir: -1 | 1) => {
    const t = si + dir;
    if (t < 0 || t >= draft.sections.length) return;
    const sections = draft.sections.slice();
    [sections[si], sections[t]] = [sections[t]!, sections[si]!];
    setSections(sections);
  };
  const patchSection = (si: number, patch: Partial<UpdateSection>) => {
    const sections = draft.sections.slice();
    sections[si] = { ...sections[si]!, ...patch };
    setSections(sections, false);
  };
  const startOver = () => {
    if (!confirm('Start this week’s update again from the log? Your edits to it will be lost.')) return;
    dropDraft(path, week);
    setDraftState(draftUpdate(doc, week, entries, issues));
    setMessages([]);
  };

  // ── Claude ─────────────────────────────────────────────────────────────────
  const askClaude = async (instruction: string) => {
    const i = instruction.trim();
    if (!i || busy) return;
    setMessages((m) => [...m, { who: 'you', text: i }]);
    setAsk('');
    if (!platform.askClaudeUpdate) {
      setMessages((m) => [...m, { who: 'claude', text: 'Claude helps with updates in the desktop app.', state: 'error' }]);
      return;
    }
    setBusy('Reading the week…');
    try {
      const r = await platform.askClaudeUpdate({ text: doc.text, draft, entries, instruction: i }, (p) => setBusy(p));
      setMessages((m) => [...m, r.ok && r.draft
        ? { who: 'claude', text: r.summary, proposal: { ...r.draft, week }, state: 'pending' }
        : { who: 'claude', text: r.error ?? r.summary ?? 'That didn’t work.', state: 'error' }]);
    } catch (e) {
      setMessages((m) => [...m, { who: 'claude', text: (e as Error).message || 'That didn’t work.', state: 'error' }]);
    } finally {
      setBusy(null);
    }
  };
  const answer = (mi: number, apply: boolean) => {
    const m = messages[mi];
    if (!m?.proposal) return;
    if (apply) setDraft(m.proposal);
    setMessages(messages.map((x, i) => (i === mi ? { ...x, state: apply ? 'applied' : 'discarded' } : x)));
  };
  const suggestions = [
    !draft.headline.trim() || !draft.summary.trim() ? 'Write the headline and summary from what’s here' : 'Rewrite the headline and summary',
    'Shorten every line for leadership',
    'Merge lines that tell the same story',
    'Make the asks direct: what we need, from whom, by when',
  ];

  // ── Sharing ────────────────────────────────────────────────────────────────
  const title = doc.title ?? 'Plan';
  const fileName = `${title} weekly update ${weekLabel(week)}`;
  const asText = () => updateText(doc, draft, entries);
  const picture = () => svgToPng(updateSvg(doc, draft, entries, { font, brand: doc.brand.name, logo }), 2);
  const copyText = async () => {
    try { await navigator.clipboard.writeText(asText()); flash('Copied as text. Paste it into Slack, Teams or an email.'); } catch { flash('Couldn’t copy'); }
  };
  const copyPicture = async () => {
    try {
      const png = await picture();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })]);
      flash('Picture copied');
    } catch {
      if (await platform.saveExport(`${fileName}.png`, 'png', await picture())) flash('Picture saved');
    }
  };
  const savePicture = async () => { if (await platform.saveExport(`${fileName}.png`, 'png', await picture())) flash('Picture saved'); };
  const markSent = () => {
    const statuses: Record<string, UpdateStatus> = {};
    for (const s of draft.sections) if (s.initiativeId && draft.statuses[s.initiativeId]) statuses[s.initiativeId] = draft.statuses[s.initiativeId]!;
    // An earlier week's update is filed under that week (its Friday), so the weeks show which have one.
    commit(addSent(doc, { on: isThisWeek ? today : week + 4, headline: draft.headline, statuses }), `Sent the weekly update for ${weekLabel(week)}`);
    flash('Marked as sent. Next week’s update shows what changed since.');
  };

  return (
    <div className="page update-page">
      <div className="update-bar">
        <div className="week-nav">
          <button className="icon-btn" aria-label="Previous week" onClick={() => setWeek(week - 7)}><Icon name="left" size={14} /></button>
          <div>
            <h1>Weekly update · {weekLabel(week)}</h1>
            <span className="small muted">
              {sentThisWeek ? `Sent ${formatLong(sentThisWeek.on)}` : 'Draft, saved on this computer'}
              {lastSentBefore(doc, week) ? ` · compared with the update sent ${formatLong(lastSentBefore(doc, week)!.on)}` : ''}
            </span>
          </div>
          <button className="icon-btn" aria-label="Next week" disabled={isThisWeek} onClick={() => setWeek(week + 7)}><Icon name="right" size={14} /></button>
        </div>
        <span className="grow" />
        <button onClick={() => void copyText()}><Icon name="copy" size={14} /> Copy as text</button>
        <button onClick={() => void copyPicture()}><Icon name="image" size={14} /> Copy picture</button>
        <button onClick={() => void savePicture()}><Icon name="export" size={14} /> Save picture…</button>
        <button className="primary" onClick={markSent}><Icon name="check" size={14} /> Mark as sent</button>
        <button className="icon-btn update-close" aria-label="Close" data-tip="Close (Esc)" onClick={onClose} autoFocus><Icon name="close" size={16} /></button>
      </div>

      <div className="update-cols">
        <aside className="update-log" aria-label="This week’s log">
          <div className="update-log-head">
            <h2>This week’s log</h2>
            <span className="small muted">{entries.filter((e) => used.has(e.key)).length} of {entries.length} in the update</span>
          </div>
          {entries.length === 0 && <p className="small faint pad">Nothing logged this week. <button className="link" onClick={onOpenLog}>Log something</button></p>}
          {entries.map((e) => {
            const on = used.has(e.key);
            return (
              <div key={e.key} className="update-log-row">
                <div className="grow">
                  <span className={`log-verb ${e.kind}`}>{KIND_LABEL[e.kind]} · {e.initiativeName ?? e.topic ?? 'Other'}</span>
                  <span className={`clamp2${on ? ' muted' : ''}`}>{e.move ? `${e.move.what}: ${e.move.from ? `${e.move.from} → ` : ''}${e.move.to} (${e.move.shift.toLowerCase()})` : e.text}</span>
                </div>
                <button className={`small${on ? '' : ' outline'}`} aria-pressed={on} aria-label={on ? 'Take out of the update' : 'Add to the update'} onClick={() => (on ? remove(e.key) : add(e))}>
                  {on ? 'Added' : 'Add'}
                </button>
              </div>
            );
          })}
          <div className="pad"><button className="link small" onClick={startOver}>Start again from the log</button></div>
        </aside>

        <main className="update-doc">
          <div className="update-doc-bar">
            <span className="muted">Group by</span>
            <div className="segmented" role="group" aria-label="Group by">
              <button aria-pressed={draft.grouping === 'initiative'} onClick={() => regroup('initiative')}>Initiative</button>
              <button aria-pressed={draft.grouping === 'kind'} onClick={() => regroup('kind')}>Delivered / problems</button>
              <button aria-pressed={draft.grouping === 'custom'} disabled title="Becomes Custom when you arrange it yourself">Custom</button>
            </div>
            <button className="small" onClick={() => regroup('timeline')} title="Every date move and milestone in one section at the top">Date moves together</button>
          </div>

          <div className="update-headline">
            <span className="eyebrow">{title} · {weekLabel(week)}</span>
            <input className="ed ed-h1" aria-label="Headline" placeholder="Headline: the week’s most important news" value={draft.headline} onChange={(e) => edit({ headline: e.target.value })} />
            <textarea className="ed ed-p" aria-label="Summary" rows={Math.max(2, Math.ceil(draft.summary.length / 95))} placeholder="Summary: two or three sentences. Write it, or ask Claude." value={draft.summary} onChange={(e) => edit({ summary: e.target.value })} />
          </div>

          {draft.sections.map((s, si) => {
            const st = s.initiativeId ? draft.statuses[s.initiativeId] : undefined;
            const prev = s.initiativeId ? was[s.initiativeId] : undefined;
            return (
              <section key={s.id} className="update-section">
                <div className="update-section-head">
                  <input className="ed ed-h2" aria-label="Section title" value={s.title} onChange={(e) => patchSection(si, { title: e.target.value })} />
                  {s.initiativeId && st && (
                    <>
                      <select className={`status-select ${st}`} aria-label={`Status of ${s.title}`} value={st}
                        onChange={(e) => edit({ statuses: { ...draft.statuses, [s.initiativeId!]: e.target.value as UpdateStatus } })}>
                        {STATUSES.map((x) => <option key={x} value={x}>{STATUS_NAMES[x]}</option>)}
                      </select>
                      <span className="small faint">{prev ? (prev === st ? 'no change' : `was ${STATUS_NAMES[prev]}`) : 'first update'}</span>
                    </>
                  )}
                  <span className="sec-acts">
                    <button className="icon-btn small" aria-label="Move section up" disabled={si === 0} onClick={() => moveSection(si, -1)}><Icon name="arrowUp" size={13} /></button>
                    <button className="icon-btn small" aria-label="Move section down" disabled={si === draft.sections.length - 1} onClick={() => moveSection(si, 1)}><Icon name="arrowDown" size={13} /></button>
                    <button className="icon-btn small" aria-label="Remove section" onClick={() => setSections(draft.sections.filter((_, i) => i !== si))}><Icon name="close" size={13} /></button>
                  </span>
                </div>
                {s.items.map((it, ii) => {
                  const e = byKey.get(it.key);
                  const m = e?.move;
                  return (
                    <div key={it.key} className="update-item">
                      <span className="bullet" aria-hidden="true">•</span>
                      <div className="grow">
                        {m && (
                          <div className="move-line">
                            <b>{m.what}</b>
                            {m.from && <><s>{m.from}</s><span aria-hidden="true">→</span></>}
                            <b>{m.tone === 'reached' ? `reached ${m.to}` : m.to}</b>
                            {!(m.tone === 'reached' && m.shift === 'reached') && <span className={`shift ${m.tone}`}>{m.shift.toLowerCase()}</span>}
                          </div>
                        )}
                        <textarea className="ed ed-item" aria-label="Line" rows={Math.max(1, Math.ceil(it.text.length / 80))} value={it.text}
                          placeholder={m ? 'Why it moved (optional)' : 'Write something'} onChange={(ev) => setItem(si, ii, ev.target.value)} />
                        <span className="item-src">
                          {e ? `${KIND_LABEL[e.kind]} · ${e.initiativeName ?? e.topic ?? 'Other'}${e.by ? ` · logged by ${nameOf(team, e.by)}` : ''}${e.move ? ' · from the date log' : ''}`
                            : it.key.startsWith('own:') ? 'Written here' : 'From another week'}
                        </span>
                      </div>
                      <span className="item-acts">
                        <button className="icon-btn small" aria-label="Move up" onClick={() => moveItem(si, ii, -1)} disabled={si === 0 && ii === 0}><Icon name="arrowUp" size={13} /></button>
                        <button className="icon-btn small" aria-label="Move down" onClick={() => moveItem(si, ii, 1)} disabled={si === draft.sections.length - 1 && ii === s.items.length - 1}><Icon name="arrowDown" size={13} /></button>
                        <button className="icon-btn small" aria-label="Take out of the update" onClick={() => remove(it.key)}><Icon name="close" size={13} /></button>
                      </span>
                    </div>
                  );
                })}
                <button className="link small add-line" onClick={() => patchSection(si, { items: [...s.items, { key: ownKey(), text: '' }] })}><Icon name="plus" size={12} /> Add a line</button>
              </section>
            );
          })}
          <button className="dashed" onClick={() => setSections([...draft.sections, { id: `s-${Date.now().toString(36)}`, title: 'New section', items: [] }])}><Icon name="plus" size={13} /> Add section</button>

          <section className="update-asks">
            <h3>Decisions and help needed</h3>
            {draft.asks.map((a, ai) => (
              <div key={a.key} className="update-item">
                <span className="bullet" aria-hidden="true">•</span>
                <textarea className="ed ed-item" aria-label="Ask" rows={Math.max(1, Math.ceil(a.text.length / 80))} value={a.text}
                  onChange={(e) => edit({ asks: draft.asks.map((x, i) => (i === ai ? { ...x, text: e.target.value } : x)) })} />
                <span className="item-acts">
                  <button className="icon-btn small" aria-label="Remove" onClick={() => edit({ asks: draft.asks.filter((_, i) => i !== ai) })}><Icon name="close" size={13} /></button>
                </span>
              </div>
            ))}
            {!draft.asks.length && <p className="small muted">Nothing asked of the readers this week. Open problems that say what would help show here.</p>}
            <button className="link small add-line" onClick={() => edit({ asks: [...draft.asks, { key: ownKey(), text: '' }] })}><Icon name="plus" size={12} /> Add an ask</button>
          </section>
        </main>

        <aside className="update-claude" aria-label="Claude">
          <div className="update-claude-head">
            <Icon name="sparkle" size={15} /><h2>Claude</h2><span className="small faint">changes only when you apply</span>
          </div>
          <div className="claude-msgs">
            {messages.length === 0 && (
              <p className="small muted">Ask Claude to write the headline and summary, tighten the wording, merge lines or regroup. You see the new draft first.</p>
            )}
            {messages.map((m, mi) => (
              <div key={mi} className={`claude-msg ${m.who}${m.state === 'error' ? ' error' : ''}`}>
                <p>{m.text}</p>
                {m.state === 'pending' && (
                  <div className="row gap">
                    <button className="small primary" onClick={() => answer(mi, true)}>Apply</button>
                    <button className="small" onClick={() => answer(mi, false)}>Discard</button>
                  </div>
                )}
                {m.state === 'applied' && <span className="small ok-text">✓ Applied</span>}
                {m.state === 'discarded' && <span className="small faint">Discarded</span>}
              </div>
            ))}
            {busy && <p className="small muted claude-busy">{busy}</p>}
          </div>
          {connected ? (
            <>
              <div className="claude-chips">
                {suggestions.map((s) => <button key={s} className="sugg" disabled={!!busy} onClick={() => void askClaude(s)}>{s}</button>)}
              </div>
              <div className="claude-ask">
                <label className="sr-only" htmlFor="update-ask">Ask Claude about this update</label>
                <input id="update-ask" className="grow" value={ask} placeholder="e.g. make the vans ask more direct" disabled={!!busy}
                  onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void askClaude(ask); }} />
                {busy ? <button onClick={() => platform.cancelClaude()}>Stop</button> : <button className="primary" disabled={!ask.trim()} onClick={() => void askClaude(ask)}>Ask</button>}
              </div>
            </>
          ) : (
            <div className="pad">
              <p className="small muted">{platform.askClaudeUpdate ? 'Connect Claude to have it help write the update.' : 'Claude helps with updates in the desktop app.'}</p>
              {platform.askClaudeUpdate && <button className="small" onClick={onConnectClaude}>Connect Claude</button>}
            </div>
          )}
        </aside>
      </div>
      {note && <div className="toast" role="status"><span>{note}</span></div>}
    </div>
  );
}

export { OTHER_SECTION };
