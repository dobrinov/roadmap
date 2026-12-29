import { useMemo, useState } from 'react';
import { type Doc, type Issue, dayLabel, docToday, goalReport, rangeLabel, readNotes, readSent, reportPeriods, sentWeekOf, weekEntries, weekOf } from '@gantt/core';
import { reportSvg } from '../reportImage';

/** How many weeks show before "Show all". */
const FIRST = 8;

export interface UpdateWeek {
  week: number;
  /** Posted (recorded in the plan, and can be shared), or not yet. */
  state: 'sent' | 'none';
  sentOn?: number;
  logged: number;
}

/** Every week from the plan's first log entry or sent report to this one, newest first, and whether its report is posted. */
export function updateWeeks(doc: Doc, _path?: string): UpdateWeek[] {
  const now = weekOf(docToday(doc));
  const sent = readSent(doc);
  const days = [...readNotes(doc).map((n) => n.on), ...sent.map(sentWeekOf)];
  const first = days.length ? Math.min(now, weekOf(Math.min(...days))) : now;
  const out: UpdateWeek[] = [];
  for (let week = now; week >= first; week -= 7) {
    // A report posted for several weeks counts for each of them.
    const s = sent.filter((x) => sentWeekOf(x) <= week && week <= (x.until ?? sentWeekOf(x) + 6)).sort((a, b) => b.on - a.on)[0];
    const logged = weekEntries(doc, week).length;
    out.push({ week, state: s ? 'sent' : 'none', ...(s ? { sentOn: s.on } : {}), logged });
  }
  return out;
}

/**
 * The weekly reports: a card for every report period with a picture of its report, made from the log: a finished week
 * (Monday to Sunday), or several when weeks went without a report (the latest covers every week since the last posted
 * one). A card opens that report to review, post and share. The week under way gets its card when it's over.
 */
export function WeeklyUpdates({ doc, issues, font, logo, weeks, onOpen }: {
  doc: Doc; path: string; issues: Issue[]; font: string; logo: string | null;
  weeks: UpdateWeek[];
  onOpen: (week: number) => void;
}) {
  const [all, setAll] = useState(false);
  const today = docToday(doc);
  const periods = useMemo(() => reportPeriods(today, doc), [doc, today]);
  const latest = periods[0]!.week;
  const cards = useMemo(() => periods.map(({ week, end }) => {
    const sent = readSent(doc).filter((x) => sentWeekOf(x) === week).sort((a, b) => b.on - a.on)[0];
    return { week, end, sentOn: sent?.on, state: sent ? 'sent' as const : 'none' as const, logged: weekEntries(doc, week, end).length };
  }), [doc, periods, weeks]);
  const shown = all ? cards : cards.slice(0, FIRST);

  // The pictures: the report as it would be shared, cut to its top.
  const pictures = useMemo(() => {
    const out = new Map<number, string>();
    for (const w of shown) {
      if (!w.logged) continue;
      const svg = reportSvg(doc, goalReport(doc, w.week, issues, w.end), { font, brand: doc.brand.name, logo });
      out.set(w.week, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    }
    return out;
  }, [doc, issues, font, logo, shown]);

  const meta = (w: (typeof cards)[number]) => w.state === 'sent' ? `Posted ${dayLabel(w.sentOn!)}`
    : w.logged ? `${w.logged} thing${w.logged === 1 ? '' : 's'} logged` : 'Nothing logged';
  const name = (w: (typeof cards)[number]) => (w.week === latest ? 'Latest' : rangeLabel(w.week, w.end));

  return (
    <section className="wu" aria-labelledby="wu-title">
      <div className="wu-head">
        <div className="grow">
          <h1 id="wu-title">Weekly reports</h1>
          <p className="muted">Made from the log: every goal with a traffic light, and what was delivered, the problems, risks and decisions.</p>
        </div>
      </div>

      <div className="wu-grid">
        {shown.map((w) => !w.logged ? (
          <div key={w.week} className="wu-card none">
            <div className="wu-empty"><span className="muted small">Nothing logged</span></div>
            <div className="wu-foot">
              <div className="grow"><b>{name(w)}</b><span className="small muted">{rangeLabel(w.week, w.end)}</span></div>
            </div>
          </div>
        ) : (
          <button key={w.week} className="wu-card" onClick={() => onOpen(w.week)} aria-label={`Report for ${rangeLabel(w.week, w.end)}: open it`}>
            <div className="wu-pic"><div className="wu-sheet"><img src={pictures.get(w.week)} alt="" /></div></div>
            <div className="wu-foot">
              <div className="grow"><b>{name(w)}</b><span className="small muted">{w.week === latest ? `${rangeLabel(w.week, w.end)} · ` : ''}{meta(w)}</span></div>
              {w.state === 'sent' && <span className="wu-chip sent">Posted</span>}
            </div>
          </button>
        ))}
      </div>
      {cards.length > FIRST && (
        <div><button className="link strong small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${cards.length} reports`}</button></div>
      )}
    </section>
  );
}
