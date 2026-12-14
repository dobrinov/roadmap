import { type Doc, type GoalReport, type Light, type ReportKind, dateChangesSummary, goalSummary, rangeLabel } from '@gantt/core';

/**
 * The weekly report as a picture, to paste into Slack: just the overview, quietly. The week and its totals; a row a
 * goal of the roadmap with its light, its name and one line on how it's going; what else happened in a sentence.
 * The details stay in the app. White, whatever the app's theme.
 */

const W = 1200;
const PX = 80;
const PY = 72;
const INNER = W - PX * 2;
const NAME_X = PX + 40;
const LINE_X = NAME_X + 280;

const C = { bg: '#FFFFFF', text: '#15171A', body: '#4B5260', label: '#6B7280', line: '#ECEDEF', later: '#B54708', earlier: '#1E9E57' };
/** The picture lists this many date changes; the rest are counted. */
const DATES_SHOWN = 8;
const LIGHT: Record<Light, { fill: string; ring: string }> = {
  red: { fill: '#D92D20', ring: '#D92D20' }, amber: { fill: '#E8A317', ring: '#E8A317' },
  green: { fill: '#1E9E57', ring: '#1E9E57' }, none: { fill: '#FFFFFF', ring: '#B5BAC2' },
};
const COUNTS: Array<{ kinds: ReportKind[]; one: string; many: string }> = [
  { kinds: ['delivered', 'reached'], one: 'delivered', many: 'delivered' },
  { kinds: ['problem'], one: 'problem', many: 'problems' },
  { kinds: ['risk'], one: 'risk', many: 'risks' },
  { kinds: ['decided'], one: 'decision', many: 'decisions' },
];

/** "3 delivered, 1 problem": what a goal or the whole week counts. */
function counted(counts: Partial<Record<ReportKind, number>>, sep: string): string {
  return COUNTS.map((c) => {
    const n = c.kinds.reduce((s, k) => s + (counts[k] ?? 0), 0);
    return n ? `${n} ${n === 1 ? c.one : c.many}` : '';
  }).filter(Boolean).join(sep);
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Rough text width for Inter-like fonts: good enough to wrap lines without measuring. */
export function width(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) w += /[A-Z0-9MW@%]/.test(ch) ? 0.66 : /[il.,'’:;|! ]/.test(ch) ? 0.3 : 0.53;
  return w * size * (bold ? 1.05 : 1);
}

export function wrap(text: string, max: number, size: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next, size, bold) <= max || !line) line = next;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
  }
  return out;
}

/** At most `max` lines, the last ending in "…" when there was more. */
function clamp(lines: string[], max: number, maxWidth: number, size: number): string[] {
  if (lines.length <= max) return lines;
  const out = lines.slice(0, max);
  let last = out[max - 1]!;
  while (last && width(`${last}…`, size) > maxWidth) last = last.replace(/\s*\S+$/, '');
  out[max - 1] = `${last.replace(/[,;:.\s]+$/, '')}…`;
  return out;
}

export function reportSvg(doc: Doc, report: GoalReport, opts: { font: string; brand?: string; logo?: string | null }): string {
  const parts: string[] = [];
  const text = (x: number, yy: number, s: string, size: number, fill: string, weight = 400, extra = '') =>
    parts.push(`<text x="${x}" y="${yy}" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(s)}</text>`);
  const label = (yy: number, s: string) => text(PX, yy, s.toUpperCase(), 13, C.label, 600, ' letter-spacing="1"');

  // The week, and its totals on the right.
  let y = PY;
  const logoW = opts.logo ? 40 : 0;
  if (opts.logo) parts.push(`<image href="${esc(opts.logo)}" x="${PX}" y="${y - 4}" width="28" height="28" preserveAspectRatio="xMinYMid meet"/>`);
  text(PX + logoW, y + 15, `${opts.brand ?? doc.brand.name ?? doc.title ?? 'Plan'} · weekly report`, 15, C.label);
  text(PX, y + 66, rangeLabel(report.week, report.end), 40, C.text, 600, ' letter-spacing="-0.8"');
  const all: Partial<Record<ReportKind, number>> = {};
  for (const g of [...report.goals, ...report.offRoadmap]) for (const [k, n] of Object.entries(g.counts)) all[k as ReportKind] = (all[k as ReportKind] ?? 0) + (n ?? 0);
  const totals = counted(all, ' · ');
  if (totals) text(W - PX, y + 64, totals, 17, C.body, 400, ' text-anchor="end"');
  y += 66 + 48;

  // A row a goal of the roadmap.
  if (report.goals.length) {
    label(y + 13, 'Roadmap');
    y += 21;
    const lineW = W - PX - LINE_X;
    for (const g of report.goals) {
      const name = wrap(g.name, LINE_X - NAME_X - 20, 20, true);
      const line = g.groups.length ? clamp(wrap(goalSummary(g).replace(/\.$/, ''), lineW, 17), 2, lineW, 17) : ['Nothing logged'];
      const h = 36 + Math.max(name.length * 26, line.length * 25);
      parts.push(`<rect x="${PX}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
      const base = y + 18 + 20;
      const light = LIGHT[g.light ?? 'none'];
      parts.push(`<circle cx="${PX + 6}" cy="${base - 7}" r="${g.light === 'none' ? 5.25 : 6}" fill="${light.fill}" stroke="${light.ring}" stroke-width="${g.light === 'none' ? 1.5 : 0}"/>`);
      name.forEach((l, i) => text(NAME_X, base + i * 26, l, 20, C.text, 600));
      line.forEach((l, i) => text(LINE_X, base + i * 25, l, 17, C.body));
      y += h;
    }
  }

  // The week's date changes: a sentence, then a row each (the biggest slips first).
  if (report.dateChanges?.length) {
    y += 48;
    label(y + 13, 'Date changes');
    y += 21;
    for (const l of wrap(dateChangesSummary(report.dateChanges), INNER, 17)) { y += 27; text(PX, y, l, 17, C.body); }
    y += 12;
    const shown = report.dateChanges.slice(0, DATES_SHOWN);
    for (const c of shown) {
      parts.push(`<rect x="${PX}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
      const base = y + 34;
      const name = clamp(wrap(c.initiative ? `${c.title} · ${c.initiative}` : c.title, LINE_X - PX - 20, 17, true), 1, LINE_X - PX - 20, 17);
      text(PX, base, name[0]!, 17, C.text, 600);
      text(LINE_X, base, `${c.from} → ${c.to}`, 17, C.body);
      text(W - PX, base, c.shift, 17, c.tone === 'later' ? C.later : c.tone === 'earlier' ? C.earlier : C.label, 600, ' text-anchor="end"');
      y += 52;
    }
    const more = report.dateChanges.length - shown.length;
    if (more > 0) { y += 24; text(PX, y, `And ${more} more in the app.`, 15, C.label); }
  }

  // What else happened, in a sentence.
  if (report.offRoadmap.length) {
    y += 48;
    label(y + 13, 'Also this week');
    y += 21;
    const sentence = report.offRoadmap.map((g) => { const c = counted(g.counts, ', '); return c ? `${g.name} (${c})` : g.name; }).join(' · ');
    for (const l of wrap(sentence, INNER, 17)) { y += 27; text(PX, y, l, 17, C.body); }
  }

  const H = y + PY;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(opts.font)}">`
    + `<rect width="${W}" height="${H}" fill="${C.bg}"/>${parts.join('')}</svg>`;
}
