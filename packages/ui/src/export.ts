import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { type Doc, computeIssues } from '@gantt/core';
import { ChartSvg } from './ChartSvg';
import { computeLayout, type ViewState } from './layout';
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
  // Exports show everything that is expanded in the current view.
  const layout = computeLayout(doc, o.view, issues);
  const markup = renderToStaticMarkup(createElement(ChartSvg, {
    doc, layout, theme: o.theme, logo: o.logo, dependencies: o.dependencies ?? true, todayLine: o.todayLine ?? true,
    legend: o.legend ?? true, transparent: o.transparent, header: o.header ?? true,
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`;
}

/** Rasterises an SVG string in the browser. */
export async function svgToPng(svg: string, scale = 2): Promise<Uint8Array> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not render the chart as an image'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(img.width * scale);
    canvas.height = Math.ceil(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    const out: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
    return new Uint8Array(await out.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const escapeScript = (s: string) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** One self-contained, interactive HTML file. */
export function exportHtml(opts: { text: string; title: string; viewer: string; logo?: string | null; theme: 'light' | 'dark'; company?: boolean }): string {
  const data = escapeScript(JSON.stringify({ text: opts.text, logo: opts.logo ?? null, theme: opts.theme, company: !!opts.company }));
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

/** The snippet people paste next to the exported embed script. */
export function embedSnippet(fileName: string): string {
  return `<script src="plan-embed.js"></script>\n<plan-chart src="${fileName}" style="height:600px"></plan-chart>`;
}

/** Recorded date changes as a picture to paste into a message or slide: a title and one row per change. */
export function dateChangesSvg(opts: { title: string; subtitle?: string; rows: Array<{ title: string; from: string; to: string; shift: string; days: number }>; theme: { bg: string; text: string; muted: string; faint: string; line: string; risk: string; ok: string; font: string } }): string {
  const { rows, theme: t } = opts;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const W = 760, PAD = 28, ROW = 38, TOP = opts.subtitle ? 84 : 64;
  const H = TOP + rows.length * ROW + PAD;
  const body = rows.map((r, i) => {
    const y = TOP + i * ROW;
    const tone = r.days > 0 ? t.risk : r.days < 0 ? t.ok : t.muted;
    return `<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" stroke="${t.line}"/>`
      + `<text x="${PAD}" y="${y + 24}" font-size="14" font-weight="600" fill="${t.text}">${esc(r.title.length > 42 ? `${r.title.slice(0, 41)}…` : r.title)}</text>`
      + `<text x="${W - PAD - 330}" y="${y + 24}" font-size="13" fill="${t.faint}" text-decoration="line-through">${esc(r.from)}</text>`
      + `<text x="${W - PAD - 220}" y="${y + 24}" font-size="13" fill="${t.muted}">→</text>`
      + `<text x="${W - PAD - 200}" y="${y + 24}" font-size="13" font-weight="600" fill="${t.text}">${esc(r.to)}</text>`
      + `<text x="${W - PAD}" y="${y + 24}" font-size="12" font-weight="600" fill="${tone}" text-anchor="end">${esc(r.shift)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(t.font)}">`
    + `<rect width="${W}" height="${H}" fill="${t.bg}"/>`
    + `<text x="${PAD}" y="${PAD + 12}" font-size="18" font-weight="600" fill="${t.text}">${esc(opts.title)}</text>`
    + (opts.subtitle ? `<text x="${PAD}" y="${PAD + 34}" font-size="12" fill="${t.muted}">${esc(opts.subtitle)}</text>` : '')
    + body + '</svg>';
}
