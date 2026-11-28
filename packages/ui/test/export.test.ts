import { describe, expect, it } from 'vitest';
import { parse } from '@gantt/core';
import { SAMPLE_PLAN } from '../../core/test/fixtures';
import { defaultView } from '../src/layout';
import { exportHtml, exportSvg } from '../src/export';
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
});
