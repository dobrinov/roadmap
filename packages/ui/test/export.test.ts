import { describe, expect, it } from 'vitest';
import { parse } from '@gantt/core';
import { SAMPLE_PLAN } from '../../core/test/fixtures';
import { defaultView } from '../src/layout';
import { DEFAULT_EXPORT_PREFS, dateChangesSvg, exportHtml, exportSvg, leaveOutOfPlan, loadExportPrefs, saveExportPrefs, sharedView } from '../src/export';

/** The data an exported HTML file hands its viewer. */
const dataOf = (html: string) => JSON.parse(/window\.__GANTT__ = (.*);<\/script>/.exec(html)![1]!.replace(/\\u003c/g, '<'));
import { lightTheme } from '../src/theme';

const doc = parse(SAMPLE_PLAN);

describe('export', () => {
  it('renders a self-contained SVG for every zoom', () => {
    for (const zoom of ['week', 'month', 'quarter'] as const) {
      const svg = exportSvg(doc, { view: { ...defaultView(doc), zoom }, theme: lightTheme, logo: 'data:image/png;base64,AAAA' });
      expect(svg.startsWith('<?xml')).toBe(true);
      expect(svg).toContain('<svg');
      expect(svg).toContain('Payments');
      expect(svg).toContain('Payments platform for AU/NZ');
      expect(svg).not.toContain('NaN');
    }
  });
  it('builds an HTML file that cannot be broken by the plan text', () => {
    const html = exportHtml({ text: 'plan "</script><b>x"', title: 'T <x>', viewer: 'console.log(1)', theme: 'light' });
    expect(html).toContain('\\u003c/script>');
    expect(html).toContain('<title>T &lt;x&gt;</title>');
    expect(html.match(/<\/script>/g)!.length).toBe(2);
  });

  it('leaves the editor rows out of pictures, even from an editable view', () => {
    for (const zoom of ['week', 'month'] as const) {
      const svg = exportSvg(doc, { view: { ...defaultView(doc), zoom, collapseByDefault: false, editable: true }, theme: lightTheme });
      expect(svg).not.toContain('Add initiative');
      expect(svg).not.toContain('Add a goal');
    }
  });

  it('never shortens row names in a picture', () => {
    const name = 'Launch Kestrel Business in the United Kingdom and Ireland with partners';
    const long = parse(SAMPLE_PLAN.replace('## NZ launch', `## ${name}`));
    const svg = exportSvg(long, { view: { ...defaultView(long), collapseByDefault: false }, theme: lightTheme, legend: false });
    expect(svg).toContain(name);
    const names = [...svg.matchAll(/<text[^>]*font-size="1[234]"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
    expect(names.filter((n) => n.endsWith('…'))).toEqual([]);
  });

  it('draws dependency lines only when asked', () => {
    const view = { ...defaultView(doc), collapseByDefault: false };
    const on = exportSvg(doc, { view, theme: lightTheme, dependencies: true });
    const off = exportSvg(doc, { view, theme: lightTheme, dependencies: false });
    expect(off.length).toBeLessThan(on.length);
  });

  it('opens the HTML file with the view it was exported from', () => {
    const view = { ...defaultView(doc), zoom: 'quarter' as const, collapseByDefault: false, collapsed: { x: true }, editable: true };
    const data = dataOf(exportHtml({ text: SAMPLE_PLAN, title: 'T', viewer: '', theme: 'light', view: sharedView(view), deps: true }));
    expect(data.view).toMatchObject({ zoom: 'quarter', collapseByDefault: false, collapsed: { x: true } });
    expect(data.view.editable).toBeUndefined();
    expect(data.deps).toBe(true);
  });

  it('leaves comments out of the HTML file unless asked, and the date log when asked', () => {
    const text = 'plan "P"  // internal\n// a note\nbrand name "A // B"\nmoved a  Jan 1 2027  to  Jan 8 2027  on Dec 1 2026\n';
    const textOf = (html: string) => dataOf(html).text as string;
    const stripped = textOf(exportHtml({ text, title: 'T', viewer: '', theme: 'light' }));
    expect(stripped).not.toContain('internal');
    expect(stripped).not.toContain('a note');
    expect(stripped).toContain('brand name "A // B"');
    expect(stripped).toContain('moved a');
    // Removed lines stay as blank lines, so line numbers still match the real file.
    expect(stripped.split('\n').length).toBe(text.split('\n').length);
    expect(textOf(exportHtml({ text, title: 'T', viewer: '', theme: 'light', leaveOut: { comments: false } }))).toBe(text);
    expect(leaveOutOfPlan(text, { dateLog: true })).not.toContain('moved');
    expect(leaveOutOfPlan(text, { dateLog: true })).toContain('// a note');
  });

  it('remembers the export settings', () => {
    const store = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const before = g.localStorage;
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    try {
      expect(loadExportPrefs()).toEqual(DEFAULT_EXPORT_PREFS);
      saveExportPrefs({ ...DEFAULT_EXPORT_PREFS, kind: 'png', legend: false });
      expect(loadExportPrefs()).toMatchObject({ kind: 'png', legend: false, comments: false });
      store.set('roadmap.export', '{"kind":"pdf","look":7}');
      expect(loadExportPrefs()).toEqual(DEFAULT_EXPORT_PREFS);
    } finally {
      g.localStorage = before;
    }
  });
});

describe('date changes picture', () => {
  const theme = { bg: '#fff', text: '#111', muted: '#555', faint: '#aaa', line: '#eee', risk: '#d00', ok: '#0a0', font: 'Inter' };
  it('shows the reason under a change, and colours by tone rather than by the end alone', () => {
    const svg = dateChangesSvg({ title: 'Cards', theme, rows: [
      { title: 'Beta', from: 'Jan 4', to: 'Jan 18', shift: '2 weeks later', tone: 'later', reason: 'Apple <review>' },
      { title: 'Build', from: 'Nov 30 – Dec 18', to: 'Nov 30 – Dec 11', shift: 'Same start, ends 1 week earlier', tone: 'same' },
    ] });
    expect(svg).toContain('Apple &lt;review&gt;');
    expect(svg).toContain('fill="#d00" text-anchor="end">2 weeks later');
    expect(svg).toContain('fill="#555" text-anchor="end">Same start, ends 1 week earlier');
    // Two rows, one with a reason line under it: 64 + 38 + 20 + 38 + 28.
    expect(svg).toContain('height="188"');
  });
});
