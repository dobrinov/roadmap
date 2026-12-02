import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { type Doc, computeIssues, tokenize } from '@gantt/core';
import { ChartSvg } from './ChartSvg';
import { computeLayout, fitLabel, type Layout, type ViewState } from './layout';
import type { ExportKind } from './platform';
import type { Theme } from './theme';

export interface SvgExportOptions {
  view: ViewState;
  theme: Theme;
  logo?: string | null;
  dependencies?: boolean;
  todayLine?: boolean;
  legend?: boolean;
  transparent?: boolean;
  header?: boolean;
}

export function exportSvg(doc: Doc, o: SvgExportOptions): string {
  const issues = computeIssues(doc);
  // Exports show everything that is expanded in the current view, but never the editor's "Add initiative" and
  // "Add a goal" rows: a picture for a board deck has nothing to click.
  const layout = computeLayout(doc, { ...o.view, editable: false }, issues);
  const markup = renderToStaticMarkup(createElement(ChartSvg, {
    doc, layout, theme: o.theme, logo: o.logo, dependencies: o.dependencies ?? true, todayLine: o.todayLine ?? true,
    legend: o.legend ?? true, transparent: o.transparent, header: o.header ?? true, labelWidth: labelColumnWidth(layout), hiddenPhases: o.view.hiddenPhases,
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`;
}

/** Row name sizes in ChartSvg: plan headings, goals, then initiatives and phases. */
const rowFont = (kind: Layout['rows'][number]['kind']) => (kind === 'section' ? 14 : kind === 'vision' ? 13 : 12);
const MIN_LABEL_WIDTH = 260;

/**
 * How wide the name column must be for every row's name to show in full. A picture can be as wide as it needs,
 * so unlike the app (where the column is fixed) names are never cut short with "…".
 */
export function labelColumnWidth(layout: Layout): number {
  let width = MIN_LABEL_WIDTH;
  for (const r of layout.rows) {
    // ChartSvg leaves 28px for the health dot and indents each level by 16px.
    const room = (w: number) => w - 28 - r.depth * 16;
    while (fitLabel(r.title, room(width), rowFont(r.kind)) !== r.title) width += 8;
  }
  return width;
}

/**
 * Rasterises an SVG string in the browser. The SVG goes in as a data: URL, not a blob: one: sites that limit images
 * to `'self' data: https:` with a Content-Security-Policy (as Dext Share does) refuse to load blob: images.
 */
export async function svgToPng(svg: string, scale = 2): Promise<Uint8Array> {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not render the chart as an image'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(img.width * scale);
  canvas.height = Math.ceil(img.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  const out: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
  return new Uint8Array(await out.arrayBuffer());
}

const escapeScript = (s: string) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The parts of the app's view an HTML export opens with: zoom, open rows, filters and plan headings. */
export type SharedView = Pick<ViewState, 'zoom' | 'board' | 'reach' | 'collapsed' | 'collapseByDefault' | 'hiddenPhases' | 'showDone' | 'attention' | 'sections' | 'company'>;

export function sharedView(view: ViewState): SharedView {
  const { zoom, board, reach, collapsed, collapseByDefault, hiddenPhases, showDone, attention, sections, company } = view;
  return { zoom, ...(board ? { board } : {}), ...(reach ? { reach } : {}), collapsed, collapseByDefault, hiddenPhases, showDone, attention, sections, company };
}

/** What to keep out of the plan text an HTML file carries (anyone who opens it can read the text). */
export interface LeaveOut {
  /** `// comments`: often internal notes. Left out unless asked for. */
  comments?: boolean;
  /** The date log (`moved` lines). */
  dateLog?: boolean;
}

/**
 * The plan text without comments and/or the date log. Removed lines are left blank rather than dropped, so a
 * "Line 12" in the export still points at line 12 of the real file.
 */
export function leaveOutOfPlan(text: string, out: LeaveOut): string {
  return text.split('\n').map((line) => {
    const toks = tokenize(line);
    if (out.dateLog && toks[0]?.text === 'moved' && !toks[0].quoted) return '';
    if (!out.comments) return line;
    // The tokenizer stops at a comment (and knows "a // b" in quotes isn't one), so whatever follows the last token is it.
    const end = toks.length ? toks[toks.length - 1]!.end : 0;
    return line.slice(end).trimStart().startsWith('//') ? line.slice(0, end).trimEnd() : line;
  }).join('\n');
}

/** One self-contained, interactive HTML file. */
export function exportHtml(opts: {
  text: string; title: string; viewer: string; logo?: string | null; theme: 'light' | 'dark'; company?: boolean;
  /** The view it opens with (the app's current one); dependency lines on or off. */
  view?: SharedView; deps?: boolean;
  /** Defaults to leaving out comments and keeping the date log. */
  leaveOut?: LeaveOut;
}): string {
  const text = leaveOutOfPlan(opts.text, { comments: true, ...opts.leaveOut });
  const data = escapeScript(JSON.stringify({ text, logo: opts.logo ?? null, theme: opts.theme, company: !!opts.company, view: opts.view, deps: !!opts.deps }));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<style>html,body{margin:0;height:100%}</style>
</head>
<body>
<div id="gantt-root" style="height:100%"></div>
<script>window.__GANTT__ = ${data};</script>
<script>${opts.viewer.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>
`;
}

/** Export settings remembered between exports (per person, on this computer). */
export interface ExportPrefs {
  kind: ExportKind;
  look: 'app' | 'light' | 'dark' | 'transparent';
  today: boolean;
  legend: boolean;
  /** HTML: keep `// comments` in the file. */
  comments: boolean;
  /** HTML: keep the date log in the file. */
  dateLog: boolean;
}

const PREFS_KEY = 'roadmap.export';
export const DEFAULT_EXPORT_PREFS: ExportPrefs = { kind: 'html', look: 'app', today: true, legend: true, comments: false, dateLog: true };
const KINDS: ExportKind[] = ['html', 'js', 'svg', 'png'];
const LOOKS: ExportPrefs['look'][] = ['app', 'light', 'dark', 'transparent'];

export function loadExportPrefs(): ExportPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<ExportPrefs>;
    const d = DEFAULT_EXPORT_PREFS;
    const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback);
    return {
      kind: v.kind && KINDS.includes(v.kind) ? v.kind : d.kind, look: v.look && LOOKS.includes(v.look) ? v.look : d.look,
      today: bool(v.today, d.today), legend: bool(v.legend, d.legend), comments: bool(v.comments, d.comments), dateLog: bool(v.dateLog, d.dateLog),
    };
  } catch { return { ...DEFAULT_EXPORT_PREFS }; }
}

export function saveExportPrefs(prefs: ExportPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked: settings just aren't remembered */ }
}

/** The snippet people paste next to the exported embed script. */
export function embedSnippet(fileName: string): string {
  return `<script src="plan-embed.js"></script>\n<plan-chart src="${fileName}" style="height:600px"></plan-chart>`;
}

/** Recorded date changes as a picture to paste into a message or slide: a title and one row per change. */
export function dateChangesSvg(opts: { title: string; subtitle?: string; rows: Array<{ title: string; from: string; to: string; shift: string; tone: 'later' | 'earlier' | 'same'; reason?: string }>; theme: { bg: string; text: string; muted: string; faint: string; line: string; risk: string; ok: string; font: string } }): string {
  const { rows, theme: t } = opts;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const W = 760, PAD = 28, ROW = 38, WHY = 20, TOP = opts.subtitle ? 84 : 64;
  // A row with a reason is taller: the reason goes on its own line under the change.
  const tops: number[] = [];
  let H = TOP;
  for (const r of rows) { tops.push(H); H += ROW + (r.reason ? WHY : 0); }
  H += PAD;
  const body = rows.map((r, i) => {
    const y = tops[i]!;
    const tone = r.tone === 'later' ? t.risk : r.tone === 'earlier' ? t.ok : t.muted;
    const why = r.reason ? `<text x="${PAD}" y="${y + 24 + WHY}" font-size="12" fill="${t.muted}">${esc(r.reason.length > 110 ? `${r.reason.slice(0, 109)}…` : r.reason)}</text>` : '';
    return `<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" stroke="${t.line}"/>`
      + `<text x="${PAD}" y="${y + 24}" font-size="14" font-weight="600" fill="${t.text}">${esc(r.title.length > 42 ? `${r.title.slice(0, 41)}…` : r.title)}</text>`
      + `<text x="${W - PAD - 330}" y="${y + 24}" font-size="13" fill="${t.faint}" text-decoration="line-through">${esc(r.from)}</text>`
      + `<text x="${W - PAD - 220}" y="${y + 24}" font-size="13" fill="${t.muted}">→</text>`
      + `<text x="${W - PAD - 200}" y="${y + 24}" font-size="13" font-weight="600" fill="${t.text}">${esc(r.to)}</text>`
      + `<text x="${W - PAD}" y="${y + 24}" font-size="12" font-weight="600" fill="${tone}" text-anchor="end">${esc(r.shift)}</text>`
      + why;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(t.font)}">`
    + `<rect width="${W}" height="${H}" fill="${t.bg}"/>`
    + `<text x="${PAD}" y="${PAD + 12}" font-size="18" font-weight="600" fill="${t.text}">${esc(opts.title)}</text>`
    + (opts.subtitle ? `<text x="${PAD}" y="${PAD + 34}" font-size="12" fill="${t.muted}">${esc(opts.subtitle)}</text>` : '')
    + body + '</svg>';
}
