import { type Doc, type GoalReport, type Light, type ReportKind, type UpdateStatus, CONFIDENCE_NEEDS_WHY, confidenceDelta, logOnlySummary, plainText, releaseRows, progressLine, rangeLabel, reportSections, shortDay } from '@gantt/core';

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

export function wrap(raw: string, max: number, size: number, bold = false): string[] {
  // A picture can't link: linked words are shown as words.
  const text = plainText(raw);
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

  // The headline and summary from the review.
  if (report.headline) { for (const l of wrap(report.headline, INNER, 26, true)) { text(PX, y, l, 26, C.text, 650); y += 34; } y += 6; }
  if (report.summary) { for (const l of wrap(report.summary, INNER, 18)) { text(PX, y, l, 18, C.body); y += 28; } }
  if (report.headline || report.summary) y += 36;

  const STATUS_LIGHT: Record<UpdateStatus, Light> = { 'at-risk': 'red', watch: 'amber', 'on-track': 'green', done: 'green' };
  const { progress, concerns, changed, unchanged } = reportSections(report);
  const rule = () => parts.push(`<rect x="${PX}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);

  // 1. Areas: a row each, with its light, how sure we are (and how that moved), and why or what moved forward.
  label(y + 13, 'Areas · how sure we are');
  y += 21;
  const lineW = W - PX - LINE_X;
  for (const { goal: g, items } of progress) {
    const name = wrap(g.name, LINE_X - NAME_X - 20, 20, true);
    const c = g.call ?? g.suggested;
    const dl = confidenceDelta(g);
    const sure = c ? `${c.confidence}% sure${dl ? ` (${dl > 0 ? '↑' : '↓'} ${Math.abs(dl)})` : ''}. ` : '';
    const said = c?.why && (g.call || c.confidence < CONFIDENCE_NEEDS_WHY) ? c.why : progressLine(items, 2);
    const line = clamp(wrap(`${sure}${said}`, lineW, 17), 3, lineW, 17);
    const h = 36 + Math.max(name.length * 26, line.length * 25);
    rule();
    const base = y + 38;
    const light = LIGHT[g.light ?? 'none'];
    parts.push(`<circle cx="${PX + 6}" cy="${base - 7}" r="${(g.light ?? 'none') === 'none' ? 5.25 : 6}" fill="${light.fill}" stroke="${light.ring}" stroke-width="${(g.light ?? 'none') === 'none' ? 1.5 : 0}"/>`);
    name.forEach((l, i) => text(NAME_X, base + i * 26, l, 20, C.text, 600));
    line.forEach((l, i) => text(LINE_X, base + i * 25, l, 17, items.length ? C.body : C.label));
    y += h;
  }
  y += 40;

  // 2. Risks, blockers and help needed: what's new first.
  label(y + 13, 'Risks, blockers and help needed');
  y += 21;
  if (!concerns.length) { rule(); text(PX, y + 34, 'Nothing blocked or at risk.', 17, C.label); y += 52; }
  for (const c of concerns) {
    const stop = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);
    const what = `${c.isNew ? 'New · ' : ''}${c.area} · ${c.item.kind === 'problem' ? 'Blocked' : 'Risk'}: ${stop(c.item.text)}${c.item.need ? ` Help needed: ${stop(c.item.need)}` : ''}`;
    const lines = clamp(wrap(what, INNER - 24, 17), 3, INNER - 24, 17);
    rule();
    parts.push(`<circle cx="${PX + 6}" cy="${y + 28}" r="5" fill="${c.item.kind === 'problem' ? LIGHT.red.fill : LIGHT.amber.fill}"/>`);
    lines.forEach((l, i) => text(PX + 24, y + 34 + i * 25, l, 17, C.text, i === 0 && c.isNew ? 500 : 400));
    y += 22 + lines.length * 25 + 8;
  }
  y += 40;

  // 3. Release schedule: what changed or isn't on track, a row each; the rest in a line; the work they wait on.
  label(y + 13, 'Release schedule');
  y += 21;
  if (!report.releases.some((r) => r.was !== undefined || r.isNew)) { rule(); text(PX, y + 34, 'No release dates changed.', 17, C.label); y += 52; }
  const whyW = W - PX - LINE_X;
  // Launches with the same news read once.
  for (const row of releaseRows(changed)) {
    const r = row.releases[0]!;
    const name = row.releases.flatMap((x) => wrap(x.title, LINE_X - NAME_X - 20, 18, true));
    const when = row.releases.length > 1 ? (row.change === 'no change' ? `${[...new Set(row.releases.map((x) => x.date))].join(', ')}, no change` : row.change)
      : `${r.done ? 'Launched ' : ''}${r.date}${r.was !== undefined ? ` (was ${shortDay(r.was)})` : r.isNew ? ' (new)' : ''}`;
    const why = clamp(wrap(row.why, whyW, 16), 3, whyW, 16);
    const h = 34 + Math.max(name.length * 24 + 22, why.length * 23);
    rule();
    const base = y + 36;
    parts.push(`<circle cx="${PX + 6}" cy="${base - 6}" r="6" fill="${LIGHT[STATUS_LIGHT[row.status]].fill}"/>`);
    name.forEach((l, i) => text(NAME_X, base + i * 24, l, 18, C.text, 600));
    text(NAME_X, base + name.length * 24, when, 15, r.tone === 'later' ? C.later : C.label, r.tone === 'later' ? 600 : 400);
    why.forEach((l, i) => text(LINE_X, base + i * 23, l, 16, C.body));
    y += h;
  }
  if (unchanged.length) {
    const lines = wrap(`On track, no change: ${unchanged.map((r) => `${r.title} ${r.date}`).join(' · ')}`, INNER - 24, 16);
    rule();
    parts.push(`<circle cx="${PX + 6}" cy="${y + 27}" r="5" fill="${LIGHT.green.fill}"/>`);
    lines.forEach((l, i) => text(PX + 24, y + 33 + i * 24, l, 16, C.body));
    y += 22 + lines.length * 24 + 8;
  }
  const groups = report.dateGroups ?? [];
  if (groups.length) {
    y += 24;
    text(PX, y, 'Work the releases wait on', 15, C.label, 600);
    y += 8;
    for (const g of groups.slice(0, DATES_SHOWN)) {
      const lines = clamp(wrap(`${g.reason ? `${g.reason.replace(/[.\s]+$/, '')}: ` : ''}${g.what}`, LINE_X + 220 - PX, 16), 2, LINE_X + 220 - PX, 16);
      rule();
      lines.forEach((l, i) => text(PX, y + 30 + i * 23, l, 16, C.body));
      text(W - PX, y + 30, g.shift, 16, g.tone === 'later' ? C.later : g.tone === 'earlier' ? C.earlier : C.label, 600, ' text-anchor="end"');
      y += 18 + lines.length * 23 + 10;
    }
    const more = groups.length - DATES_SHOWN;
    if (more > 0) { y += 24; text(PX, y, `And ${more} more in the app.`, 15, C.label); }
  }
  const logOnly = logOnlySummary(report);
  if (logOnly) { y += 48; text(PX, y, `${logOnly} The details are in the app.`, 15, C.label); }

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
