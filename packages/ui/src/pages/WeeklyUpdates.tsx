import { useMemo, useState } from 'react';
import { type Doc, type Issue, dayLabel, docToday, draftUpdate, readNotes, readSent, weekEntries, weekLabel, weekOf } from '@gantt/core';
import { updateSvg } from '../updateImage';
import { Icon } from '../icons';
import { loadDraft } from './UpdatePage';

/** How many weeks show before "Show all". */
const FIRST = 8;

export interface UpdateWeek {
  week: number;
  /** Sent (recorded in the plan), a draft kept on this computer, or nothing yet. */
  state: 'sent' | 'draft' | 'none';
  sentOn?: number;
  logged: number;
}

/** The weeks with a draft kept on this computer. */
function draftWeeks(path: string): number[] {
  const out: number[] = [];
  try {
    const prefix = `roadmap:update:${path}:`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) { const w = Number(k.slice(prefix.length)); if (Number.isFinite(w)) out.push(w); }
    }
  } catch { /* storage blocked: no drafts */ }
  return out;
}

/** Every week from the plan's first log entry, sent update or draft to this one, newest first, and whether it has an update. */
export function updateWeeks(doc: Doc, path: string): UpdateWeek[] {
  const now = weekOf(docToday(doc));
  const sent = readSent(doc);
  const days = [...readNotes(doc).map((n) => n.on), ...sent.map((s) => s.on), ...draftWeeks(path)];
  const first = days.length ? Math.min(now, weekOf(Math.min(...days))) : now;
  const out: UpdateWeek[] = [];
  for (let week = now; week >= first; week -= 7) {
    const s = sent.filter((x) => x.on >= week && x.on <= week + 6).sort((a, b) => b.on - a.on)[0];
    const logged = weekEntries(doc, week).length;
    out.push({ week, state: s ? 'sent' : loadDraft(path, week) ? 'draft' : 'none', ...(s ? { sentOn: s.on } : {}), logged });
  }
  return out;
}

/**
 * The weekly updates: a card for every week with a picture of its update, and a gap for the weeks without one. A card
 * opens that week's update to edit, copy or send.
 */
export function WeeklyUpdates({ doc, path, issues, font, logo, weeks, onOpen }: {
  doc: Doc; path: string; issues: Issue[]; font: string; logo: string | null;
  weeks: UpdateWeek[];
  onOpen: (week: number) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? weeks : weeks.slice(0, FIRST);
  const recent = weeks.slice(0, FIRST);
  const had = recent.filter((w) => w.state !== 'none').length;
  const now = weekOf(docToday(doc));
  const thisWeek = weeks.find((w) => w.week === now);

  // The pictures: the update as it would be sent, cut to its top.
  const pictures = useMemo(() => {
    const out = new Map<number, string>();
    const sent = readSent(doc);
    for (const w of shown) {
      if (w.state === 'none') continue;
      const entries = weekEntries(doc, w.week);
      const draft = loadDraft(path, w.week) ?? draftUpdate(doc, w.week, entries, issues);
      const headline = sent.find((s) => s.on === w.sentOn)?.headline;
      const svg = updateSvg(doc, headline && !draft.headline ? { ...draft, headline } : draft, entries, { font, brand: doc.brand.name, logo });
      out.set(w.week, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, path, issues, font, logo, weeks, all]);

  const meta = (w: UpdateWeek) => w.state === 'sent' ? `Sent ${dayLabel(w.sentOn!)}`
    : w.logged ? `${w.logged} thing${w.logged === 1 ? '' : 's'} logged` : 'Nothing logged';

  return (
    <section className="wu" aria-labelledby="wu-title">
      <div className="wu-head">
        <div className="grow">
          <h1 id="wu-title">Weekly updates</h1>
          <p className="muted">
            Written from the log.{' '}
            {!had ? 'None written yet.' : recent.length === 1 ? 'This week has one.' : `${had} of the last ${recent.length} weeks ${had === 1 ? 'has' : 'have'} one.`}
          </p>
        </div>
        <button className="primary" onClick={() => onOpen(now)}>
          <Icon name={thisWeek && thisWeek.state !== 'none' ? 'pencil' : 'plus'} size={14} />
          {thisWeek?.state === 'sent' ? 'Open this week’s update' : thisWeek?.state === 'draft' ? 'Finish this week’s update' : 'Write this week’s update'}
        </button>
      </div>

      <div className="wu-grid">
        {shown.map((w) => w.state === 'none' ? (
          <div key={w.week} className="wu-card none">
            <div className="wu-empty">
              <span className="muted small">No update {w.week === now ? 'yet' : 'this week'}</span>
              <button className="small" onClick={() => onOpen(w.week)} aria-label={`Write the update for ${weekLabel(w.week)}`}>Write it now</button>
            </div>
            <div className="wu-foot">
              <div className="grow"><b>{w.week === now ? 'This week' : weekLabel(w.week)}</b><span className="small muted">{meta(w)}</span></div>
            </div>
          </div>
        ) : (
          <button key={w.week} className="wu-card" onClick={() => onOpen(w.week)}
            aria-label={`${w.state === 'sent' ? 'Sent' : 'Draft'} update for ${weekLabel(w.week)}: open it`}>
            <div className="wu-pic"><div className="wu-sheet"><img src={pictures.get(w.week)} alt="" /></div></div>
            <div className="wu-foot">
              <div className="grow"><b>{w.week === now ? 'This week' : weekLabel(w.week)}</b><span className="small muted">{meta(w)}</span></div>
              <span className={`wu-chip ${w.state}`}>{w.state === 'sent' ? 'Sent' : 'Draft'}</span>
            </div>
          </button>
        ))}
      </div>
      {weeks.length > FIRST && (
        <div><button className="link strong small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${weeks.length} weeks`}</button></div>
      )}
    </section>
  );
}
