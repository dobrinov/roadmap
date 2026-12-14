import { type Doc, type GoalReport, type Light, WAY_NAMES, askWho, briefCounts, doneByArea, openFor, logOnlySummary, plainText, rangeLabel, reportBrief } from '@gantt/core';

/**
 * The weekly report as a picture, to paste into Slack, as short as the report: what we did, what is in the way (asking
 * for help first, then what is just so they know), and the dates that changed. The details stay in the app. White,
 * whatever the app's theme.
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
  const totals = briefCounts(reportBrief(report)).join(' · ');
  if (totals) text(W - PX, y + 64, totals, 17, C.body, 400, ' text-anchor="end"');
  y += 66 + 48;

  // The headline and summary from the review.
  if (report.headline) { for (const l of wrap(report.headline, INNER, 26, true)) { text(PX, y, l, 26, C.text, 650); y += 34; } y += 6; }
  if (report.summary) { for (const l of wrap(report.summary, INNER, 18)) { text(PX, y, l, 18, C.body); y += 28; } }
  if (report.headline || report.summary) y += 36;

  const { done, help, fyi, dates, kept } = reportBrief(report);
  const rule = () => parts.push(`<rect x="${PX}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
  const stop = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);
  const AREA_W = 200;
  const TEXT_X = PX + AREA_W;
  const TEXT_W = W - PX - TEXT_X;
  /** A row: a small label on the left, the words on the right. */
  const row = (left: string, body: string, opts2: { color?: string; dot?: string; ask?: string } = {}) => {
    const lines = clamp(wrap(body, TEXT_W, 17), 4 * body.split("\n").length, TEXT_W, 17);
    const ask = opts2.ask ? clamp(wrap(opts2.ask, TEXT_W, 16, true), 2, TEXT_W, 16) : [];
    rule();
    if (opts2.dot) parts.push(`<circle cx="${PX + 6}" cy="${y + 28}" r="5" fill="${opts2.dot}"/>`);
    const name = clamp(wrap(left, AREA_W - (opts2.dot ? 44 : 24), 14), 2, AREA_W - 24, 14);
    name.forEach((l, i) => text(PX + (opts2.dot ? 20 : 0), y + 33 + i * 19, l, 14, C.label, 500));
    lines.forEach((l, i) => text(TEXT_X, y + 33 + i * 25, l, 17, opts2.color ?? C.text));
    ask.forEach((l, i) => text(TEXT_X, y + 33 + lines.length * 25 + 4 + i * 23, l, 16, LIGHT.red.fill, 600));
    y += 22 + Math.max(lines.length * 25 + (ask.length ? 4 + ask.length * 23 : 0), name.length * 19) + 10;
  };

  // 1. What we did.
  label(y + 13, 'What we did');
  y += 21;
  if (!done.length) { rule(); text(PX, y + 34, 'Nothing delivered or decided this week.', 17, C.label); y += 52; }
  for (const { area, items } of doneByArea({ done, help, fyi, dates, kept })) {
    // One area, its things one under the other.
    row(area, items.map((item) => stop(`${item.kind === 'decided' ? 'Decided: ' : ''}${item.text}`)).join('\n'));
  }
  y += 40;

  // 2. In the way: what asks leaders for help first, then what is just so they know.
  label(y + 13, 'In the way');
  y += 21;
  if (!help.length && !fyi.length) { rule(); text(PX, y + 34, 'Nothing in the way this week.', 17, C.label); y += 52; }
  const aged = (c: (typeof help)[number]) => { const o = openFor(c); return o ? ` · ${o}` : ''; };
  for (const c of help) {
    const who = askWho(c.item);
    row(`Needs your help · ${c.area}${aged(c)}`, stop(c.item.text), { dot: LIGHT.red.fill, ask: `Ask${who ? ` (${who})` : ''}: ${stop(c.item.need!)}` });
  }
  for (const c of fyi) row(`${WAY_NAMES[c.item.kind] ?? 'Risk'} · ${c.area}${aged(c)}`, stop(c.item.text),
    { dot: c.item.kind === 'unclear' ? '#9CA3AF' : c.item.kind === 'waiting' ? '#2563EB' : LIGHT.amber.fill });
  y += 40;

  // 3. Dates that changed.
  label(y + 13, 'Dates that changed');
  y += 21;
  if (!dates.length) { rule(); text(PX, y + 34, 'No dates changed.', 17, C.label); y += 52; }
  for (const d of dates.slice(0, DATES_SHOWN)) {
    const when = d.was && d.now ? `${d.was} → ${d.now}` : d.shift;
    row(d.what, `${when}${d.why ? `. ${stop(d.why)}` : '.'}`, { color: C.text });
  }
  if (dates.length > DATES_SHOWN) { y += 24; text(PX, y, `And ${dates.length - DATES_SHOWN} more in the app.`, 15, C.label); }
  if (dates.length && kept.length) { y += 30; text(PX, y, 'Every other launch keeps its date.', 15, C.label); }

  const logOnly = logOnlySummary(report);
  if (logOnly) { y += 48; text(PX, y, `${logOnly} The details are in the app.`, 15, C.label); }

  const H = y + PY;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(opts.font)}">`
    + `<rect width="${W}" height="${H}" fill="${C.bg}"/>${parts.join('')}</svg>`;
}
