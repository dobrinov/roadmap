import { type Doc, type UpdateDraft, type WeekEntry, STATUS_NAMES, lastSentBefore, weekLabel } from '@gantt/core';

/**
 * The weekly update as a picture (SVG, turned into PNG to paste into a message or a slide): the headline and summary,
 * each section with its status, date moves with old and new dates, and the decisions needed. Light, whatever the
 * app's theme, since it's read in other places.
 */

const W = 1080;
const PAD = 64;
const INNER = W - PAD * 2;

const C = {
  bg: '#FFFFFF', text: '#18181B', body: '#3F3F46', muted: '#52525B', faint: '#71717A', line: '#E4E4E7', soft: '#F4F4F5',
  ok: '#15803D', okSoft: '#F0FDF4', okLine: '#BBF7D0', watch: '#B45309', watchSoft: '#FFFBEB', watchLine: '#FDE68A',
  risk: '#B91C1C', riskSoft: '#FEF2F2', riskLine: '#FECACA', riskHead: '#991B1B',
};

const STATUS_COLORS = {
  'on-track': [C.ok, C.okSoft, C.okLine], done: [C.ok, C.okSoft, C.okLine], watch: [C.watch, C.watchSoft, C.watchLine], 'at-risk': [C.risk, C.riskSoft, C.riskLine],
} as const;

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

export function updateSvg(doc: Doc, draft: UpdateDraft, entries: WeekEntry[], opts: { font: string; brand?: string; logo?: string | null }): string {
  const byKey = new Map(entries.map((e) => [e.key, e] as const));
  const was = lastSentBefore(doc, draft.week)?.statuses ?? {};
  const parts: string[] = [];
  let y = PAD;
  const text = (x: number, yy: number, s: string, size: number, fill: string, weight = 400, extra = '') =>
    parts.push(`<text x="${x}" y="${yy}" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(s)}</text>`);

  // Header: who it's from and which week.
  const from = (opts.brand ?? doc.brand.name ?? doc.title ?? 'Plan').toUpperCase();
  const logoW = opts.logo ? 44 : 0;
  if (opts.logo) parts.push(`<image href="${esc(opts.logo)}" x="${PAD}" y="${y}" width="36" height="36" preserveAspectRatio="xMinYMid meet"/>`);
  text(PAD + logoW, y + 14, doc.title && opts.brand !== doc.title ? `${from} · ${doc.title.toUpperCase()}` : from, 14, C.muted, 600, ' letter-spacing="0.5"');
  text(PAD + logoW, y + 50, 'Weekly update', 36, C.text, 700);
  text(W - PAD, y + 50, weekLabel(draft.week), 18, C.muted, 500, ' text-anchor="end"');
  y += 70;
  parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="2" fill="${C.text}"/>`);
  y += 40;

  if (draft.headline.trim()) {
    for (const l of wrap(draft.headline.trim(), INNER, 30, true)) { y += 34; text(PAD, y, l, 30, C.text, 700); }
    y += 14;
  }
  if (draft.summary.trim()) {
    for (const l of wrap(draft.summary.trim(), INNER, 18)) { y += 27; text(PAD, y, l, 18, C.body); }
    y += 12;
  }

  for (const s of draft.sections) {
    const items = s.items.filter((i) => i.text.trim() || byKey.get(i.key)?.move);
    if (!items.length && !s.initiativeId) continue;
    y += 28;
    const st = s.initiativeId ? draft.statuses[s.initiativeId] : undefined;
    // The title, and the status on the right.
    const titleLines = wrap(s.title.trim() || 'Untitled', st ? INNER - 200 : INNER, 21, true);
    titleLines.forEach((l, i) => text(PAD, y + 20 + i * 27, l, 21, C.text, 700));
    if (st) {
      const [fg, bg, line] = STATUS_COLORS[st];
      const prev = was[s.initiativeId!];
      const label = `${STATUS_NAMES[st]}${prev && prev !== st ? (STATUS_ORDER[st] > STATUS_ORDER[prev] ? ' ↓' : ' ↑') : ''}`;
      const pw = width(label, 14, true) + 26;
      parts.push(`<rect x="${W - PAD - pw}" y="${y}" width="${pw}" height="28" rx="14" fill="${bg}" stroke="${line}"/>`);
      text(W - PAD - pw / 2, y + 19, label, 14, fg, 700, ' text-anchor="middle"');
      if (prev && prev !== st) text(W - PAD - pw - 10, y + 19, `was ${STATUS_NAMES[prev]}`, 13, C.faint, 400, ' text-anchor="end"');
    }
    y += 20 + (titleLines.length - 1) * 27 + 8;
    parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
    y += 4;
    for (const it of items) {
      const e = byKey.get(it.key);
      const m = e?.move;
      if (m) {
        y += 30;
        // "Build ends   8 Jan → 22 Jan   +2 weeks"
        let x = PAD + 18;
        parts.push(`<circle cx="${PAD + 5}" cy="${y - 6}" r="3" fill="${C.faint}"/>`);
        text(x, y, m.what, 17, C.text, 600);
        x += width(m.what, 17, true) + 14;
        if (m.from) {
          text(x, y, m.from, 17, C.faint, 400, ' text-decoration="line-through"');
          x += width(m.from, 17) + 8;
          text(x, y, '→', 17, C.faint);
          x += 24;
        }
        text(x, y, m.tone === 'reached' ? `reached ${m.to}` : m.to, 17, C.text, 600);
        x += width(m.tone === 'reached' ? `reached ${m.to}` : m.to, 17, true) + 12;
        const tone = m.tone === 'later' ? [C.watch, C.watchSoft] : m.tone === 'earlier' || m.tone === 'reached' ? [C.ok, C.okSoft] : [C.muted, C.soft];
        const shift = m.tone === 'reached' && m.shift === 'reached' ? '' : m.shift.toLowerCase();
        if (shift) {
          const sw = width(shift, 13, true) + 18;
          if (x + sw <= W - PAD) {
            parts.push(`<rect x="${x}" y="${y - 17}" width="${sw}" height="23" rx="11.5" fill="${tone[1]}"/>`);
            text(x + 9, y, shift, 13, tone[0]!, 700);
          }
        }
        for (const l of wrap(it.text.trim(), INNER - 18, 15)) { y += 22; text(PAD + 18, y, l, 15, C.muted); }
        y += 4;
        continue;
      }
      const lines = wrap(it.text.trim(), INNER - 18, 17);
      lines.forEach((l, i) => {
        y += i === 0 ? 30 : 25;
        if (i === 0) parts.push(`<circle cx="${PAD + 5}" cy="${y - 6}" r="3" fill="${C.faint}"/>`);
        text(PAD + 18, y, l, 17, C.body);
      });
      y += 4;
    }
  }

  const asks = draft.asks.map((a) => a.text.trim()).filter(Boolean);
  if (asks.length) {
    y += 36;
    const rows = asks.map((a) => wrap(a, INNER - 64, 18));
    const h = 56 + rows.reduce((n, r) => n + r.length * 26 + 8, 0);
    parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="${h}" rx="16" fill="${C.riskSoft}"/>`);
    text(PAD + 28, y + 36, asks.length === 1 ? 'DECISION NEEDED' : 'DECISIONS AND HELP NEEDED', 14, C.riskHead, 700, ' letter-spacing="0.5"');
    let yy = y + 48;
    for (const r of rows) {
      r.forEach((l, i) => {
        yy += 26;
        if (i === 0 && rows.length > 1) parts.push(`<circle cx="${PAD + 33}" cy="${yy - 6}" r="3" fill="${C.riskHead}"/>`);
        text(PAD + (rows.length > 1 ? 46 : 28), yy, l, 18, C.text);
      });
      yy += 8;
    }
    y += h;
  }

  y += 48;
  parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
  y += 28;
  text(PAD, y, `${doc.title ?? 'Plan'} · from the work log`, 13, C.faint);
  text(W - PAD, y, 'Made with Roadmap', 13, C.faint, 400, ' text-anchor="end"');
  const H = y + PAD - 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(opts.font)}">`
    + `<rect width="${W}" height="${H}" fill="${C.bg}"/>${parts.join('')}</svg>`;
}

/** Worse is higher: a status that went up the list got worse (↓), down got better (↑). */
const STATUS_ORDER = { done: 0, 'on-track': 1, watch: 2, 'at-risk': 3 } as const;
