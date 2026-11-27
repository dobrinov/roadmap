import { describe, expect, it } from 'vitest';
import {
  SAMPLE_PLAN, computeIssues, countable, describeChanges, diffLines, formatShort, newPlanText, parse,
  PROCESS_TEMPLATES, setDone, setFixed, shiftItem, editLines, initiativeStatus, parseIso,
} from '../src';

const doc = parse(SAMPLE_PLAN);

describe('parse', () => {
  it('reads the title from plan and from the older gantt keyword', () => {
    expect(parse('plan "Café"').title).toBe('Café');
    expect(parse('gantt "Café"').title).toBe('Café');
    expect(parse('gantt "Café"').diagnostics).toEqual([]);
  });

  it('reads the sample without diagnostics', () => {
    expect(doc.diagnostics).toEqual([]);
    expect(doc.title).toBe('Payments roadmap — H2');
    expect(doc.visions.map((v) => v.title)).toEqual([
      'Payments platform for AU/NZ', 'Cards that work everywhere', 'Self-serve supplier payments', 'Undecided',
    ]);
    expect(doc.phases.map((p) => p.id)).toEqual(['spike', 'build', 'wait', 'beta', 'ga']);
  });

  it('infers years across the new year from the range', () => {
    const beta = doc.itemById.get('region-beta')!;
    expect(formatShort(beta.start)).toBe('Nov 9');
    expect(beta.end).toBe(parseIso('2027-01-10'));
    expect(doc.itemById.get('region-ga')!.start).toBe(parseIso('2027-01-12'));
  });

  it('understands durations, soft ends, tentative dates and flags', () => {
    const becs = doc.itemById.get('becs')!;
    expect(becs.form).toBe('duration');
    expect(becs.end - becs.start + 1).toBe(28);
    expect(doc.itemById.get('cards-beta')!.softEnd).toBe(true);
    expect(doc.itemById.get('cards-ga')!.tentative).toBe(true);
    expect(doc.itemById.get('apple-pay')!.by).toBe('Apple');
    expect(doc.itemById.get('region-build')!.done).toBe(true);
    expect(doc.itemById.get('region-ga')!.fixed).toBe(true);
    expect(doc.itemById.get('cards-beta')!.after).toEqual(['apple-pay', 'google-wallet']);
  });

  it('reads undecided initiatives with and without a window', () => {
    const und = doc.visions.find((v) => v.title === 'Undecided')!;
    expect(und.initiatives.map((i) => i.maybe?.text)).toEqual(['Jan .. Mar', 'Feb .. Mar', '']);
    expect(und.initiatives[0]!.maybe!.start).toBe(parseIso('2027-01-01'));
    expect(und.initiatives[0]!.maybe!.end).toBe(parseIso('2027-03-31'));
  });

  it('reports helpful diagnostics', () => {
    const bad = parse('# V\n## I\nbuld Nov 1 .. Nov 3\nbuild Nov 9 .. Nov 2\nbuild Nov 1 x after nope');
    expect(bad.diagnostics.map((d) => d.line)).toEqual([2, 3, 4]);
    expect(bad.diagnostics[0]!.message).toContain('not a phase');
  });
});

describe('checks', () => {
  const issues = computeIssues(doc);
  it('finds the overdue blocker, the buffer rule and the stale spike', () => {
    const kinds = countable(issues).map((i) => `${i.kind}:${i.itemId}`);
    expect(kinds).toContain('overdue:au-entity');
    expect(kinds).toContain('buffer:cards-ga');
    expect(kinds).toContain('stale:push-prov');
  });
  it('rolls status up to initiatives', () => {
    const ini = doc.initiatives.find((i) => i.title === 'AU/NZ region')!;
    expect(initiativeStatus(doc, ini, issues).tone).toBe('risk');
    const und = doc.initiatives.find((i) => i.title === 'Multi-currency wallets')!;
    expect(initiativeStatus(doc, und, issues).tone).toBe('maybe');
  });
});

describe('edits', () => {
  it('shifts an item and cascades to dependents, preserving formatting', () => {
    const { text, moves, blocked } = shiftItem(doc, 'apple-pay', 0, 14);
    expect(moves.map((m) => m.id).sort()).toEqual(['apple-pay', 'cards-beta', 'cards-ga']);
    expect(blocked).toEqual([]);
    expect(text).toContain('wait   Nov 18 .. Dec 29   apple-pay      "Apple Pay approval"      by Apple   after push-prov');
    expect(text).toContain('beta   Jan 11 .. ~Mar 12  cards-beta');
    expect(text).toContain('ga     Mar 15?            cards-ga');
    expect(parse(text).diagnostics).toEqual([]);
  });

  it('never moves fixed dates and reports them instead', () => {
    const { text, blocked } = shiftItem(doc, 'npp-approval', 0, 30);
    expect(blocked).toEqual(['region-ga']);
    const after = parse(text);
    expect(after.itemById.get('region-ga')!.start).toBe(doc.itemById.get('region-ga')!.start);
    expect(computeIssues(after).some((i) => i.title.startsWith('Committed date at risk'))).toBe(true);
  });

  it('keeps durations as durations', () => {
    const { text } = shiftItem(doc, 'npp', 7);
    expect(text).toContain('build  Nov 16 +4w         npp');
  });

  it('marks done and fixed', () => {
    const t = setDone(doc, 'push-prov', true);
    expect(parse(t).itemById.get('push-prov')!.done).toBe(true);
    const t2 = setFixed(parse(t), 'push-prov', true);
    expect(t2).toContain('"Push provisioning" done fixed');
    expect(setDone(parse(t2), 'push-prov', false)).toContain('"Push provisioning" fixed');
  });

  it('edits line ranges', () => {
    expect(editLines('a\nb\nc', 2, 2, 'x\ny')).toBe('a\nx\ny\nc');
    expect(editLines('a\nb\nc', 2, 3, '')).toBe('a');
    expect(editLines('a\nb', 3, 2, 'z')).toBe('a\nb\nz');
  });

  it('describes what changed', () => {
    const { text } = shiftItem(doc, 'apple-pay', 0, 14);
    const ch = describeChanges(doc, parse(text));
    expect(ch.map((c) => c.what)).toEqual(['Apple Pay approval', 'Spend cards in mobile wallets Beta', 'Spend cards in mobile wallets GA']);
    expect(diffLines(doc.text, text).filter((l) => l.kind !== 'same')).toHaveLength(6);
  });
});

describe('templates', () => {
  it('creates a valid new plan for every process', () => {
    for (const p of PROCESS_TEMPLATES) {
      const d = parse(newPlanText({ title: 'Test', process: p }));
      expect(d.diagnostics).toEqual([]);
      expect(d.phases.length).toBe(p.phases.length);
    }
  });
});

import { upsertDirective } from '../src';
describe('directives', () => {
  it('upserts brand lines in the header', () => {
    let t = upsertDirective(SAMPLE_PLAN, ['brand', 'accent'], '#4F46E5');
    expect(t.split('\n')[4]).toBe('brand accent #4F46E5');
    t = upsertDirective(t, ['brand', 'name'], 'Acme Payments');
    expect(t).toContain('brand name "Acme Payments"');
    t = upsertDirective(t, ['brand', 'accent'], null);
    expect(t).not.toContain('brand accent');
    expect(parse(t).brand).toEqual({ name: 'Acme Payments' });
  });
});
