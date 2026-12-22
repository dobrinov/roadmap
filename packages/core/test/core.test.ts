import { describe, expect, it } from 'vitest';
import { computeIssues, countable, describeChanges, diffLines, formatShort, newPlanText, parse, PROCESS_TEMPLATES, setDone, setFixed, shiftItem, editLines, initiativeStatus, parseIso, blockedItems, setBlocked, setLanes, openBefore, setDoneWithBefore, calmColor, COLOR_NAMES } from '../src';
import { SAMPLE_PLAN } from './fixtures';

const doc = parse(SAMPLE_PLAN);

describe('parse', () => {
  it('ignores a blocked flag once all of the initiative\'s work is done', () => {
    const d = parse('plan "A"\ntoday 2026-12-18\n# V\n## Legal  blocked "waiting for legal"\nbuild Dec 4 .. Dec 17 a done\n## B\nbuild Dec 18 .. Dec 20 b after a');
    expect(d.initiatives[0]!.blocked).toBeUndefined();
    expect(computeIssues(d).filter((i) => i.kind === 'blocked')).toEqual([]);
    expect(blockedItems(d).size).toBe(0);
    expect(parse(d.text.replace(' done', '')).initiatives[0]!.blocked).toEqual({ reason: 'waiting for legal' });
  });
  it('reads the title from plan and from the older gantt keyword', () => {
    expect(parse('plan "Café"').title).toBe('Café');
    expect(parse('gantt "Café"').title).toBe('Café');
    expect(parse('gantt "Café"').diagnostics).toEqual([]);
  });

  it('reads the month the financial year starts in', () => {
    expect(parse('plan "A"').yearStart).toBe(0);
    expect(parse('plan "A"\nyear starts Apr').yearStart).toBe(3);
    expect(parse('plan "A"\nyear starts July').yearStart).toBe(6);
    expect(parse('plan "A"\nyear starts soon').diagnostics).toHaveLength(1);
  });

  it('reads blocked initiatives and holds up everything after them', () => {
    const vp = doc.initiatives.find((i) => i.title === 'Vendor portal')!;
    expect(vp.blocked).toEqual({ reason: "Legal hasn't signed off the vendor terms" });
    const held = blockedItems(doc);
    expect(held.get('portal-build')?.direct).toBe(true);
    // Payment runs GA waits on the portal build, so it is held up too; its other work is not.
    expect(held.get('runs-ga')?.direct).toBe(false);
    expect(held.has('runs-build')).toBe(false);
    const runs = doc.initiatives.find((i) => i.title === 'Payment runs')!;
    expect(initiativeStatus(doc, runs, computeIssues(doc)).text).toBe('Waiting on Vendor portal, which is blocked');
    expect(computeIssues(doc).map((i) => i.kind)).toContain('blocked');
    // Flag and unflag round-trip through the text.
    const cleared = parse(setBlocked(doc, vp.id, null));
    expect(cleared.initiatives.find((i) => i.title === 'Vendor portal')!.blocked).toBeUndefined();
    expect(blockedItems(cleared).size).toBe(0);
    const again = parse(setBlocked(cleared, vp.id, 'Waiting on "legal"'));
    expect(again.initiatives.find((i) => i.title === 'Vendor portal')!.blocked).toEqual({ reason: "Waiting on 'legal'" });
  });

  it('only lets something be done once everything before it is', () => {
    // AU/NZ region GA waits on its beta (which waits on the AU entity account) and on the NPP approval (which waits on NPP build).
    const before = openBefore(doc, 'region-ga').map((i) => i.id).sort();
    expect(before).toEqual(['au-entity', 'npp', 'npp-approval', 'region-beta']);
    // Finished work doesn't count: the region build is already done.
    expect(before).not.toContain('region-build');
    expect(openBefore(doc, 'region-build')).toEqual([]);
    const after = parse(setDoneWithBefore(doc, 'region-ga'));
    expect(['region-ga', ...before].every((id) => after.itemById.get(id)!.done)).toBe(true);
    expect(after.itemById.get('becs')!.done).toBe(false);
  });

  it('keeps red, amber and orange for problems', () => {
    expect(calmColor('amber')).toBe('teal');
    expect(calmColor('red')).toBe('indigo');
    expect(calmColor('orange')).toBe('purple');
    expect(calmColor('pink')).toBe('purple');
    expect(calmColor('#EC4899')).toBe('indigo');
    expect(calmColor('#EAB308')).toBe('indigo');
    expect(calmColor('#E11D48')).toBe('indigo');
    expect(calmColor('#2563EB')).toBe('#2563EB');
    expect(COLOR_NAMES).not.toContain('amber');
    expect(COLOR_NAMES).not.toContain('pink');
    expect(COLOR_NAMES.length).toBeGreaterThanOrEqual(12);
  });

  it('reads a planned timeframe on an initiative heading', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## Gift cards  Apr .. Jun 2027\n## Plans for May\n## NZ launch  Jan .. Feb 2027  blocked "why"\nbuild Jan 4 .. Mar 5 nz');
    expect(d.diagnostics).toEqual([]);
    const [gift, may, nz] = d.initiatives;
    expect(gift!.title).toBe('Gift cards');
    expect(gift!.window).toEqual({ start: parseIso('2027-04-01'), end: parseIso('2027-06-30'), text: 'Apr .. Jun 2027' });
    expect(may!.title).toBe('Plans for May');
    expect(may!.window).toBeUndefined();
    expect(nz!.title).toBe('NZ launch');
    expect(nz!.blocked?.reason).toBe('why');
    expect(initiativeStatus(d, gift!, []).text).toMatch(/^Planned for Apr 1 2027 – Jun 30 2027/);
    expect(computeIssues(d).find((i) => i.kind === 'window')?.title).toBe('NZ launch runs outside its timeframe');
  });

  it('reads lane choices and writes them back with the other heading flags', () => {
    const d = parse('plan "A"\nlanes one\n# V\n## X  lanes split  blocked "why"\nbuild Jan 1 .. Jan 9 a\n## Y  maybe Jan .. Mar  lanes auto');
    expect(d.diagnostics).toEqual([]);
    expect(d.lanes).toBe('one');
    expect(d.initiatives.map((i) => [i.title, i.lanes, i.blocked?.reason])).toEqual([['X', 'split', 'why'], ['Y', 'auto', undefined]]);
    expect(d.initiatives[1]!.maybe?.text).toBe('Jan .. Mar');
    const t = setLanes(d, d.initiatives[0]!.id, 'one');
    expect(t).toContain('## X  lanes one  blocked "why"');
    expect(setLanes(parse(t), d.initiatives[0]!.id, null)).toContain('## X  blocked "why"');
    expect(setBlocked(parse(t), d.initiatives[0]!.id, null)).toContain('## X  lanes one\n');
  });

  it('reads the sample without diagnostics', () => {
    expect(doc.diagnostics).toEqual([]);
    expect(doc.title).toBe('Payments');
    expect(doc.visions.map((v) => v.title)).toEqual([
      'Payments platform for AU/NZ', 'Ledger and payouts', 'Cards that work everywhere', 'Self-serve supplier payments', 'Undecided',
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
  it('finds the overdue blocker, the buffer rule, and late work that nothing waits on', () => {
    const kinds = countable(issues).map((i) => `${i.kind}:${i.itemId}`);
    expect(kinds).toContain('overdue:au-entity');
    expect(kinds).toContain('buffer:cards-ga');
    expect(kinds).toContain('overdue:push-prov');
  });
  it('rolls status up to initiatives', () => {
    const ini = doc.initiatives.find((i) => i.title === 'AU/NZ region')!;
    // Late is amber (a warning); red is for blocked work.
    expect(initiativeStatus(doc, ini, issues).tone).toBe('watch');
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
    expect(computeIssues(after).some((i) => i.title.startsWith('Agreed date at risk'))).toBe(true);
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
