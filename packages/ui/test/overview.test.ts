import { describe, expect, it } from 'vitest';
import { computeIssues, parse } from '@gantt/core';
import { boardHtml, buildBoard, missingWords, monthText } from '../src/overview';

const PLAN = `plan "Payments roadmap"
today 2026-12-02
range Sep 2026 .. Dec 2027
phase build "Build" blue solid required
phase beta "Beta" violet solid
phase ga "GA" green milestone required
freeze "Holiday freeze" Dec 18 .. Jan 4

# Faster payouts
## Instant payouts
> Payouts in minutes, any day.
public "Get paid out in minutes, any day of the week."
build Nov 1 .. Dec 6 done
beta Dec 7 .. Dec 16
ga Dec 17 ip-ga fixed

## Payout reports
build Dec 1 .. Jan 10
ga Jan 12

# Checkout
## Apple Pay on checkout
public "Shoppers pay with one tap."
build Nov 1 .. Nov 29 done
ga Dec 21 ap-ga

## Fraud rules v2
> Rules learn from chargebacks.
internal
ga Nov 26 done

## Bulk refunds
public "Refund many payments in one go."
ga Nov 12 done

## Old work
ga Sep 1 done

# Platform
## Partner API v3
public "One API for partners."
build Nov 1 .. Dec 20
beta Jan 5 .. Feb 28
ga Mar 3 2027

## Dispute automation  maybe Apr .. Jun 2027

# Cards
## Virtual cards  blocked "Waiting on the card issuer"
public "Create a card for every supplier."
ga Jan 20 fixed
`;
const doc = parse(PLAN);
const today = doc.today!;
const issues = computeIssues(doc);
const titles = (cs: Array<{ title: string }>) => cs.map((c) => c.title);

describe('the high-level board', () => {
  it('sorts initiatives into shipped, coming soon and later', () => {
    const b = buildBoard(doc, issues, 'high', today, 90);
    expect(doc.diagnostics).toEqual([]);
    // Newest first; work that finished long ago isn't mentioned.
    expect(titles(b.shipped)).toEqual(['Fraud rules v2', 'Bulk refunds']);
    // By their next launch.
    expect(titles(b.soon)).toEqual(['Instant payouts', 'Apple Pay on checkout', 'Payout reports', 'Virtual cards']);
    // Committed first, undecided last.
    expect(titles(b.later)).toEqual(['Partner API v3', 'Dispute automation']);
    expect(b.freezes.map((f) => f.name)).toEqual(['Holiday freeze']);
  });

  it('looks a month back and ahead by default, and as far as the slider says', async () => {
    const { columnHint, reachText } = await import('../src/overview');
    const b = buildBoard(doc, issues, 'high', today);
    expect(b.reach).toBe(30);
    expect([columnHint(b, 'shipped'), columnHint(b, 'soon'), reachText(b.reach)]).toEqual(['Last month', 'Next month', '1 month']);
    // Only what lands in the next month is coming soon; the rest waits under Later.
    expect(b.soon.every((c) => c.when! <= today + 30)).toBe(true);
    expect(b.later.length).toBeGreaterThan(buildBoard(doc, issues, 'high', today, 90).later.length);
    const year = buildBoard(doc, issues, 'high', today, 365);
    expect(columnHint(year, 'soon')).toBe('Next year');
    expect(year.shipped.length).toBeGreaterThanOrEqual(2);
    // Customers always get three months, whatever the slider says.
    expect(buildBoard(doc, issues, 'external', today, 14).reach).toBe(90);
  });

  it('gives the internal details: description, exact date, goal and what is at risk', () => {
    const b = buildBoard(doc, issues, 'high', today);
    const ip = b.soon.find((c) => c.id === 'instant-payouts')!;
    expect(ip).toMatchObject({ text: 'Payouts in minutes, any day.', whenText: 'Dec 17', goal: 'Faster payouts', status: { tone: 'ok', text: 'On track' } });
    const ap = b.soon.find((c) => c.id === 'apple-pay-on-checkout')!;
    expect(ap.status).toEqual({ tone: 'watch', text: 'In a freeze' });
    expect(ap.notes[0]).toMatch(/Holiday freeze/);
    expect(b.later.find((c) => c.id === 'dispute-automation')).toMatchObject({ undecided: true, whenText: 'Undecided · maybe Apr .. Jun 2027' });
  });

  it('says on hover why a card is at risk, including what earlier work in the chain holds it up', () => {
    const chain = parse(`plan "Chain"
today 2026-12-02
phase build "Build" blue solid
phase ga "GA" green milestone
phase wait "Waiting" grey solid anywhere

# Cards
## Card issuing  blocked "Waiting on the issuer"
build Dec 1 .. Dec 20 ci-build

## Debit  
build Dec 21 .. Jan 10 after ci-build
ga Jan 12

## Employee cards
wait Nov 20 .. Dec 20 by "Legal"
`);
    const b = buildBoard(chain, computeIssues(chain), 'high', chain.today!, 90);
    const all = [...b.soon, ...b.later];
    const debit = all.find((c) => c.id === 'debit')!;
    expect(debit.status?.tone).toBe('risk');
    expect(debit.notes.join('\n')).toMatch(/Card issuing/);
    expect(debit.notes.join('\n')).toMatch(/Waiting on the issuer/);
    const emp = all.find((c) => c.id === 'employee-cards')!;
    expect(emp.status?.tone).toBe('watch');
    expect(emp.notes[0]).toMatch(/Legal/);
  });

  it('shows customers only their words, by month, and nothing internal or undecided', () => {
    const b = buildBoard(doc, issues, 'external', today);
    expect(titles(b.shipped)).toEqual(['Bulk refunds']);
    expect(b.soon.find((c) => c.id === 'instant-payouts')).toMatchObject({ text: 'Get paid out in minutes, any day of the week.', whenText: 'December', notes: [] });
    expect(b.soon.every((c) => !c.status && !c.team)).toBe(true);
    // Coming soon needs an agreed launch with nothing blocking it: a goal date or a blocked initiative waits under Later, undated.
    expect(titles(b.soon)).toEqual(['Instant payouts']);
    expect(b.later.map((c) => [c.title, c.whenText])).toEqual([['Apple Pay on checkout', ''], ['Payout reports', ''], ['Virtual cards', ''], ['Partner API v3', '']]);
    expect(b.heldBack).toBe(2);
    expect(b.freezes).toEqual([]);
    expect(titles(missingWords(b))).toEqual(['Payout reports']);
  });

  it('names next year in months', () => {
    expect(monthText(parse('plan "x"\ntoday 2027-01-12\n').today!, today)).toBe('January 2027');
  });

  it('exports a customer page with only what customers may see', () => {
    const html = boardHtml(buildBoard(doc, issues, 'external', today), { title: 'Payments roadmap', brand: 'Acme' });
    expect(html).toContain('Get paid out in minutes');
    expect(html).toContain('Acme · Product updates · December 2026');
    for (const secret of ['Fraud rules', 'Payout reports', 'Dispute', 'Holiday freeze', 'Payouts in minutes, any day.', 'build']) expect(html).not.toContain(secret);
  });
});

describe('the board on screen', () => {
  it('asks the person editing for missing customer words, and never shows that card when shared', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { Board } = await import('../src/Board');
    const b = buildBoard(doc, issues, 'external', today);
    const editing = renderToStaticMarkup(createElement(Board, { board: b, onOpen: () => {}, onAddWords: () => {}, onKeepInternal: () => {} }));
    expect(editing).toContain('Only you see this');
    expect(editing).toContain('Add a description');
    expect(editing).not.toMatch(/needs? a description for customers/);
    const shared = renderToStaticMarkup(createElement(Board, { board: b }));
    expect(shared).not.toContain('Payout reports');
    expect(shared).toContain('Get paid out in minutes');
    const high = renderToStaticMarkup(createElement(Board, { board: buildBoard(doc, issues, 'high', today), onOpen: () => {} }));
    expect(high).toContain('Holiday freeze');
    expect(high).toContain('In a freeze');
  });
});

describe('the next three months strip', () => {
  it('keeps names apart: launches close together go on rows of their own', async () => {
    const { stripLabels } = await import('../src/overview');
    const crowded = parse(`plan "x"\ntoday 2026-12-02\nphase ga "GA" green milestone required\n# G\n${['A first launch', 'B second launch', 'C third launch'].map((t) => `## ${t}\nga Dec 10\n`).join('')}## D launch far away in February\nga Feb 20\n`);
    const { labels, rows } = stripLabels(buildBoard(crowded, computeIssues(crowded), 'high', crowded.today!, 90), 900);
    expect(labels.map((l) => l.row)).toEqual([2, 1, 0, 0]);
    expect(rows).toBe(3);
    // Near the right edge a name ends at its diamond instead of running off the strip.
    expect(labels[3]!.side).toBe('left');
    for (const a of labels) for (const b of labels) {
      if (a === b || a.row !== b.row) continue;
      const span = (l: typeof a) => (l.side === 'right' ? [l.x, l.x + l.w] : [l.x - l.w, l.x]);
      const [a0, a1] = span(a); const [b0, b1] = span(b);
      expect(a1 <= b0 || b1 <= a0).toBe(true);
    }
  });
});

describe('the strip of what is ahead', () => {
  const plan = (days: string[]) => parse(`plan "x"\ntoday 2026-12-02\nphase ga "GA" green milestone required\n# G\n${days.map((d, k) => `## Launch number ${k}\nga ${d}\n`).join('')}`);

  it('never puts a name across another launch’s line, and never loops forever on launches on the same day', async () => {
    const { stripLabels } = await import('../src/overview');
    const doc = plan(['Dec 10', 'Dec 10', 'Dec 10', 'Dec 11', 'Dec 12', 'Dec 20']);
    const { labels } = stripLabels(buildBoard(doc, computeIssues(doc), 'high', doc.today!), 600);
    expect(labels).toHaveLength(6);
    const span = (l: (typeof labels)[number]) => (l.side === 'right' ? [l.x - 4, l.x + l.w] : [l.x - l.w, l.x + 4]);
    for (const a of labels) for (const b of labels) {
      if (a === b || b.row >= a.row) continue;
      // b is lower down: a's line passes through b's row, so b's name must not cover it, unless they share a day.
      const [b0, b1] = span(b);
      if (a.x !== b.x) expect(a.x <= b0 - 3 || a.x >= b1 + 3).toBe(true);
    }
  });

  it('marks dates along the line: weeks for a month, months further out', async () => {
    const { stripTicks } = await import('../src/overview');
    const doc = plan(['Dec 10']);
    const month = stripTicks(buildBoard(doc, [], 'high', doc.today!, 30)).map((t) => t.label);
    expect(month).toEqual(['Today', 'Dec 7', 'Dec 14', 'Dec 21', 'Dec 28']);
    const half = stripTicks(buildBoard(doc, [], 'high', doc.today!, 182)).map((t) => t.label);
    expect(half).toEqual(['Today', 'Jan 2027', 'Feb', 'Mar', 'Apr', 'May', 'Jun']);
  });
});
