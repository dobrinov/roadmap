import { type Doc, type GoalReport, type Light, type ReportGoal, type ReportKind, LIGHT_NAMES, REPORT_KIND_NAMES, rangeLabel } from '@gantt/core';
import { esc, width, wrap } from './updateImage';

/**
 * The weekly report as a picture, to paste into Slack or a slide: every goal with its light and why, opened up to its
 * initiatives' lines, and the topics off the roadmap last. Light, whatever the app's theme.
 */

const W = 1080;
const PAD = 64;
const INNER = W - PAD * 2;
const KIND_W = 96;

const C = {
  bg: '#FFFFFF', text: '#18181B', body: '#3F3F46', muted: '#52525B', faint: '#71717A', line: '#E4E4E7', soft: '#F4F4F5',
  ok: '#15803D', watch: '#B45309', risk: '#B91C1C', riskSoft: '#FEF2F2', watchSoft: '#FFFBEB',
};
const LIGHT: Record<Light, string> = { green: '#16A34A', amber: '#D97706', red: '#DC2626', none: '#FFFFFF' };
const KIND_COLOR: Partial<Record<ReportKind, string>> = { delivered: C.ok, reached: C.ok, problem: C.risk, risk: C.watch };

export function reportSvg(doc: Doc, report: GoalReport, opts: { font: string; brand?: string; logo?: string | null }): string {
  const parts: string[] = [];
  let y = PAD;
  const text = (x: number, yy: number, s: string, size: number, fill: string, weight = 400, extra = '') =>
    parts.push(`<text x="${x}" y="${yy}" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(s)}</text>`);

  const from = (opts.brand ?? doc.brand.name ?? doc.title ?? 'Plan').toUpperCase();
  const logoW = opts.logo ? 44 : 0;
  if (opts.logo) parts.push(`<image href="${esc(opts.logo)}" x="${PAD}" y="${y}" width="36" height="36" preserveAspectRatio="xMinYMid meet"/>`);
  text(PAD + logoW, y + 14, doc.title && from !== doc.title.toUpperCase() ? `${from} · ${doc.title.toUpperCase()} · WEEKLY REPORT` : `${from} · WEEKLY REPORT`, 14, C.muted, 600, ' letter-spacing="0.5"');
  text(PAD + logoW, y + 52, rangeLabel(report.week, report.end), 36, C.text, 700);
  y += 72;
  parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="2" fill="${C.text}"/>`);
  y += 12;

  const goal = (g: ReportGoal) => {
    y += 40;
    const light = g.light;
    if (light) parts.push(`<circle cx="${PAD + 10}" cy="${y - 8}" r="9" fill="${LIGHT[light]}"${light === 'none' ? ` stroke="${C.faint}" stroke-width="2"` : ''}/>`);
    else parts.push(`<circle cx="${PAD + 10}" cy="${y - 8}" r="8" fill="none" stroke="${C.faint}" stroke-width="2" stroke-dasharray="3 3"/>`);
    text(PAD + 32, y, g.name, 22, C.text, 700);
    if (light && light !== 'none') text(PAD + 32 + width(g.name, 22, true) + 14, y, LIGHT_NAMES[light], 15, LIGHT[light], 700);
    if (!g.groups.length) { y += 26; text(PAD + 32, y, 'Nothing logged this week.', 16, C.faint); y += 6; return; }
    if (light && light !== 'green') for (const l of wrap(g.why, INNER - 32, 15)) { y += 23; text(PAD + 32, y, l, 15, C.muted, 400, ' font-style="italic"'); }
    y += 8;
    for (const grp of g.groups) {
      if (grp.name) { y += 30; text(PAD + 32, y, grp.name, 17, C.text, 600); }
      for (const it of grp.items) {
        const lines = wrap(it.text.trim() + (it.carried ? ' (still open)' : ''), INNER - 32 - KIND_W, 16);
        const doing = it.doing ? wrap(`→ ${it.doing.trim()}`, INNER - 32 - KIND_W, 15) : [];
        const need = it.need ? wrap(`Needs: ${it.need.trim()}`, INNER - 32 - KIND_W, 15) : [];
        const h = 14 + lines.length * 23 + (doing.length + need.length) * 21;
        const bg = it.kind === 'problem' ? C.riskSoft : it.kind === 'risk' ? C.watchSoft : '';
        y += 8;
        if (bg) parts.push(`<rect x="${PAD + 24}" y="${y}" width="${INNER - 24}" height="${h}" rx="8" fill="${bg}"/>`);
        let yy = y + 2;
        text(PAD + 34, yy + 21, REPORT_KIND_NAMES[it.kind].toUpperCase(), 12, KIND_COLOR[it.kind] ?? C.muted, 700, ' letter-spacing="0.4"');
        for (const l of lines) { yy += 23; text(PAD + 32 + KIND_W, yy, l, 16, C.body); }
        for (const l of doing) { yy += 21; text(PAD + 32 + KIND_W, yy, l, 15, C.muted); }
        for (const l of need) { yy += 21; text(PAD + 32 + KIND_W, yy, l, 15, C.risk, 600); }
        y += h;
      }
    }
    y += 10;
  };
  const section = (title: string, goals: ReportGoal[]) => {
    if (!goals.length) return;
    y += 44;
    text(PAD, y, title, 14, C.muted, 700, ' letter-spacing="0.6"');
    y += 10;
    parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
    goals.forEach(goal);
  };
  section('ROADMAP GOALS', report.goals);
  section('NOT ON THE ROADMAP', report.offRoadmap);

  y += 40;
  parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="1" fill="${C.line}"/>`);
  y += 28;
  text(PAD, y, `${doc.title ?? 'Plan'} · from the work log`, 13, C.faint);
  text(W - PAD, y, 'Made with Roadmap', 13, C.faint, 400, ' text-anchor="end"');
  const H = y + PAD - 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(opts.font)}">`
    + `<rect width="${W}" height="${H}" fill="${C.bg}"/>${parts.join('')}</svg>`;
}
