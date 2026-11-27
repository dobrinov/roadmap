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
