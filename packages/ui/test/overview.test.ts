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
ga Dec 17 ip-ga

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
`;
const doc = parse(PLAN);
const today = doc.today!;
const issues = computeIssues(doc);
const titles = (cs: Array<{ title: string }>) => cs.map((c) => c.title);

describe('the high-level board', () => {
  it('sorts initiatives into shipped, coming soon and later', () => {
    const b = buildBoard(doc, issues, 'high', today);
    expect(doc.diagnostics).toEqual([]);
    // Newest first; work that finished long ago isn't mentioned.
    expect(titles(b.shipped)).toEqual(['Fraud rules v2', 'Bulk refunds']);
    // By their next launch.
    expect(titles(b.soon)).toEqual(['Instant payouts', 'Apple Pay on checkout', 'Payout reports']);
    // Committed first, undecided last.
    expect(titles(b.later)).toEqual(['Partner API v3', 'Dispute automation']);
    expect(b.freezes.map((f) => f.name)).toEqual(['Holiday freeze']);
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

  it('shows customers only their words, by month, and nothing internal or undecided', () => {
    const b = buildBoard(doc, issues, 'external', today);
    expect(titles(b.shipped)).toEqual(['Bulk refunds']);
    expect(b.soon.find((c) => c.id === 'instant-payouts')).toMatchObject({ text: 'Get paid out in minutes, any day of the week.', whenText: 'December', notes: [] });
    expect(b.soon.every((c) => !c.status && !c.team)).toBe(true);
    expect(b.later.map((c) => [c.title, c.whenText])).toEqual([['Partner API v3', '']]);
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
    expect(editing).toContain('1 needs a description for customers');
    const shared = renderToStaticMarkup(createElement(Board, { board: b }));
    expect(shared).not.toContain('Payout reports');
    expect(shared).toContain('Get paid out in minutes');
    const high = renderToStaticMarkup(createElement(Board, { board: buildBoard(doc, issues, 'high', today), onOpen: () => {} }));
    expect(high).toContain('Holiday freeze');
    expect(high).toContain('In a freeze');
  });
});
