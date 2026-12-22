import { type Doc, type GoalReport, type ShareSection, shows, type Light, type UpdateStatus, WAY_NAMES, areaOverview, askWho, doneByArea, openFor, logOnlySummary, plainText, rangeLabel, reportBrief, workMoved } from '@gantt/core';

/**
 * The weekly report as a picture, to paste into Slack, as short as the report: where each area stands, what asks
 * leaders for help, what we did, what else is in the way, and every launch's date. The details stay in the app.
 * White, whatever the app's theme; amber, not red, for what needs leaders.
 */

const W = 1200;
const PX = 80;
const PY = 72;
const INNER = W - PX * 2;
const NAME_X = PX + 40;
const LINE_X = NAME_X + 280;

const C = { bg: '#FFFFFF', text: '#15171A', body: '#4B5260', label: '#6B7280', line: '#ECEDEF', later: '#B54708', earlier: '#1E9E57', help: '#92400E', helpSoft: '#FEF3C7', slipSoft: '#FFFBEB', head: '#FAFAFA' };
const STATE: Record<UpdateStatus, { name: string; dot: string }> = {
  'at-risk': { name: 'At risk', dot: '#EA580C' }, watch: { name: 'Watch', dot: '#EAB308' }, 'on-track': { name: 'On track', dot: '#16A34A' }, done: { name: 'Done', dot: '#A1A1AA' },
};
/** Lights, worst first. */
const RANK: UpdateStatus[] = ['at-risk', 'watch', 'on-track', 'done'];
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

export function reportSvg(doc: Doc, report: GoalReport, opts: { font: string; brand?: string; logo?: string | null; sections?: readonly ShareSection[] }): string {
  const on = (x: ShareSection) => shows(opts.sections, x);
  const parts: string[] = [];
  const text = (x: number, yy: number, s: string, size: number, fill: string, weight = 400, extra = '') =>
    parts.push(`<text x="${x}" y="${yy}" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(s)}</text>`);
  const label = (yy: number, s: string) => text(PX, yy, s.toUpperCase(), 13, C.label, 600, ' letter-spacing="1"');

  // The week.
  let y = PY;
  const logoW = opts.logo ? 40 : 0;
  if (opts.logo) parts.push(`<image href="${esc(opts.logo)}" x="${PX}" y="${y - 4}" width="28" height="28" preserveAspectRatio="xMinYMid meet"/>`);
  text(PX + logoW, y + 15, `${opts.brand ?? doc.brand.name ?? doc.title ?? 'Plan'} · weekly report`, 15, C.label);
  text(PX, y + 66, rangeLabel(report.week, report.end), 40, C.text, 600, ' letter-spacing="-0.8"');
  y += 66 + 48;

  // The headline and summary from the review.
  if (report.headline) { for (const l of wrap(report.headline, INNER, 26, true)) { text(PX, y, l, 26, C.text, 650); y += 34; } y += 6; }
  if (report.summary) { for (const l of wrap(report.summary, INNER, 18)) { text(PX, y, l, 18, C.body); y += 28; } }
  if (report.headline || report.summary) y += 30;

  const brief = reportBrief(report);
  const { done, dates, kept } = brief;
  const help = on('help') ? brief.help : [];
  const fyi = on('fyi') ? brief.fyi : [];
  const rule = (x = PX, w = INNER) => parts.push(`<rect x="${x}" y="${y}" width="${w}" height="1" fill="${C.line}"/>`);
  const stop = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);
  const box = (top: number, h: number, fill = C.bg) => parts.push(`<rect x="${PX}" y="${top}" width="${INNER}" height="${h}" rx="14" fill="${fill}" stroke="${C.line}"/>`);

  // 1. The areas at a glance: light (and what it was, if it changed), next launch, where it is.
  const areas = on('areas') ? areaOverview(report) : [];
  if (areas.length) {
    const cols = { name: PX + 20, state: PX + 250, next: PX + 390, why: PX + 540 };
    const whyW = W - PX - 20 - cols.why;
    const top = y;
    const rows: Array<{ a: (typeof areas)[number]; why: string[]; name: string[]; h: number }> = areas.map((a) => {
      const why = clamp(wrap(a.why, whyW, 14), 2, whyW, 14);
      const name = clamp(wrap(a.name, 210, 15, true), 2, 210, 15);
      return { a, why, name, h: 22 + Math.max(why.length, name.length, a.next || a.was ? 2 : 1) * 19 };
    });
    const height = 38 + rows.reduce((n, r) => n + r.h, 0);
    box(top, height);
    parts.push(`<rect x="${PX + 1}" y="${top + 1}" width="${INNER - 2}" height="36" rx="13" fill="${C.head}"/>`);
    const head = (x: number, s2: string) => text(x, top + 24, s2.toUpperCase(), 11, C.label, 600, ' letter-spacing="1"');
    head(cols.name, 'Area'); head(cols.state, 'State'); head(cols.next, 'Next launch'); head(cols.why, 'Where we are');
    y = top + 38;
    rows.forEach((r, i) => {
      if (i) rule(PX + 1, INNER - 2);
      const base = y + 26;
      r.name.forEach((l, k) => text(cols.name, base + k * 19, l, 15, C.text, 600));
      parts.push(`<circle cx="${cols.state + 4}" cy="${base - 5}" r="4.5" fill="${STATE[r.a.status].dot}"/>`);
      text(cols.state + 16, base, STATE[r.a.status].name, 14, C.text);
      // Its light changed since the last posted report: what it was, and which way.
      if (r.a.was) {
        const worse = RANK.indexOf(r.a.status) < RANK.indexOf(r.a.was);
        text(cols.state + 16, base + 19, `${worse ? '↓' : '↑'} was ${STATE[r.a.was].name.toLowerCase()}`, 12, worse ? STATE['at-risk'].dot : C.label);
      }
      if (r.a.next) { text(cols.next, base, r.a.next.date, 14, C.text, 600); text(cols.next, base + 19, clamp(wrap(r.a.next.title, 140, 12), 1, 140, 12)[0]!, 12, C.label); }
      else text(cols.next, base, 'None planned', 14, C.label);
      r.why.forEach((l, k) => text(cols.why, base + k * 19, l, 14, C.body));
      y += r.h;
    });
    y = top + height + 36;
  }

  // 2. What asks leaders for help: a card each, calm amber, never red.
  for (const c of help) {
    const tw = INNER - 48;
    const lines = clamp(wrap(stop(c.item.text), tw, 16), 4, tw, 16);
    const who = askWho(c.item);
    const ask = clamp(wrap(`Ask${who ? ` (${who})` : ''}: ${stop(c.item.need!)}`, tw, 17, true), 2, tw, 17);
    const h = 24 + 22 + 12 + ask.length * 25 + 6 + lines.length * 23 + 20;
    box(y, h);
    const label2 = `WE NEED YOUR HELP · ${c.area.toUpperCase()}`;
    parts.push(`<rect x="${PX + 24}" y="${y + 20}" width="${width(label2, 12, true) + 24}" height="24" rx="12" fill="${C.helpSoft}"/>`);
    text(PX + 36, y + 36, label2, 12, C.help, 650, ' letter-spacing="0.6"');
    const o = openFor(c);
    if (o) text(W - PX - 24, y + 36, o, 13, C.help, 600, ' text-anchor="end"');
    let ty = y + 24 + 22 + 12 + 20;
    ask.forEach((l) => { text(PX + 24, ty, l, 17, C.text, 600); ty += 25; });
    ty += 6;
    lines.forEach((l) => { text(PX + 24, ty, l, 16, C.body); ty += 23; });
    y += h + 16;
  }
  if (help.length) y += 20;

  const AREA_W = 200;
  const TEXT_X = PX + AREA_W;
  const TEXT_W = W - PX - TEXT_X;
  /** A row: a small label on the left, the words on the right. */
  const row = (left: string, body: string, opts2: { color?: string; dot?: string } = {}) => {
    const lines = clamp(wrap(body, TEXT_W, 17), 4 * body.split("\n").length, TEXT_W, 17);
    rule();
    if (opts2.dot) parts.push(`<circle cx="${PX + 6}" cy="${y + 28}" r="5" fill="${opts2.dot}"/>`);
    const name = clamp(wrap(left, AREA_W - (opts2.dot ? 44 : 24), 14), 2, AREA_W - 24, 14);
    name.forEach((l, i) => text(PX + (opts2.dot ? 20 : 0), y + 33 + i * 19, l, 14, C.label, 500));
    lines.forEach((l, i) => text(TEXT_X, y + 33 + i * 25, l, 17, opts2.color ?? C.text));
    y += 22 + Math.max(lines.length * 25, name.length * 19) + 10;
  };

  // 3. What we did.
  if (on('done')) {
    label(y + 13, 'What we did');
    y += 21;
    if (!done.length) { rule(); text(PX, y + 34, 'Nothing delivered or decided this week.', 17, C.label); y += 52; }
    for (const { area, items } of doneByArea(brief)) {
      row(area, items.map((item) => stop(`${item.kind === 'decided' ? 'Decided: ' : ''}${item.text}`)).join('\n'));
    }
    y += 40;
  }

  // 4. What else is in the way, just so they know.
  if (fyi.length) {
    label(y + 13, help.length ? 'Also in the way' : 'In the way');
    y += 21;
    const aged = (c: (typeof fyi)[number]) => { const o = openFor(c); return o ? ` · ${o}` : ''; };
    for (const c of fyi) row(`${WAY_NAMES[c.item.kind] ?? 'Risk'} · ${c.area}${aged(c)}`, stop(c.item.text),
      { dot: c.item.kind === 'unclear' ? '#9CA3AF' : c.item.kind === 'waiting' ? '#2563EB' : LIGHT.amber.fill });
    y += 40;
  } else if (on('help') && on('fyi') && !help.length) { label(y + 13, 'In the way'); y += 21; rule(); text(PX, y + 34, 'Nothing in the way this week.', 17, C.label); y += 92; }

  // 5. Every launch's date: what moved, highlighted, then what holds.
  if (on('dates')) {
    const launchMoves = dates.filter((d) => d.launchId);
    label(y + 13, `Launch dates${launchMoves.length ? ` · ${launchMoves.length} moved` : ''}`);
    y += 21;
    const DX = PX + 520, WX = PX + 660;
    const whyW2 = W - PX - WX;
    for (const d of dates.slice(0, DATES_SHOWN)) {
      const why = clamp(wrap(d.was ? `Was ${d.was}. ${d.why ? stop(d.why) : ''}` : `${d.shift}. ${d.why ? stop(d.why) : ''}`, whyW2, 15), 3, whyW2, 15);
      const name = clamp(wrap(d.what, 500, 16, true), 2, 500, 16);
      const h = 20 + Math.max(why.length * 21, name.length * 22) + 12;
      if (d.launchId) parts.push(`<rect x="${PX}" y="${y}" width="${INNER}" height="${h}" fill="${C.slipSoft}"/>`);
      rule();
      name.forEach((l, k) => text(PX + 12, y + 31 + k * 22, l, 16, C.text, 600));
      text(DX, y + 31, d.now ?? d.shift, 16, d.tone === 'later' ? C.later : C.text, 600);
      why.forEach((l, k) => text(WX, y + 31 + k * 21, l, 15, d.launchId ? C.later : C.body));
      y += h;
    }
    if (dates.length > DATES_SHOWN) { y += 24; text(PX, y, `And ${dates.length - DATES_SHOWN} more in the app.`, 15, C.label); y += 10; }
    for (const r of kept) {
      rule();
      text(PX + 12, y + 29, clamp(wrap(r.title, 500, 16), 1, 500, 16)[0]!, 16, C.text);
      text(DX, y + 29, r.date, 16, C.text);
      text(WX, y + 29, 'Holds', 15, C.label);
      y += 44;
    }
    if (!dates.length && !kept.length) { rule(); text(PX, y + 34, 'No launch dates.', 17, C.label); y += 52; }
    const moved = workMoved(report);
    if (moved.length) { y += 34; text(PX, y, `${moved.length === 1 ? '1 phase of work' : `${moved.length} phases of work`} also moved without moving a launch.`, 15, C.label); }
  }

  const logOnly = logOnlySummary(report);
  if (logOnly) { y += 30; text(PX, y, `${logOnly} The details are in the app.`, 15, C.label); }

  const H = y + PY;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(opts.font)}">`
    + `<rect width="${W}" height="${H}" fill="${C.bg}"/>${parts.join('')}</svg>`;
}
