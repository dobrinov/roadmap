import { describe, expect, it } from 'vitest';
import {
  addSent, asks, computeIssues, goalReport, inBrief, launchSnapshot, parse, readNotes, readReviews, readSent, releasePath, reportText,
  areasToConfirm, areaOverview, workMoved, reportBrief, lightChange, releaseRows, reportSections, linkParts, plainText, slackLinks, reopenReport, reviewFor, saveReview, sentFor, weekEntries,
} from '../src';

const PLAN = `plan "Payments"
range Oct 2026 .. Apr 2027
today 2026-12-14

phase ga     "General availability"  green   milestone required
phase build  "Build"                 indigo  solid     optional
phase beta   "Beta"                  teal    solid     optional
phase wait   "External task"         indigo  hatched   optional anywhere

# Cards
## Employee cards
wait   Dec 19 .. Feb 9    apple   "Apple Pay approval"  by Apple
build  Dec 11 .. Jan 2    ec-build  "Employee cards in the web"
beta   Jan 18 .. Feb 23   ec-beta  "Beta CA"  after ec-build apple
ga     Feb 24             ec-ga    after ec-beta
## Company cards
beta   Oct 28 .. Jan 17   cc-beta
ga     Jan 18             cc-ga  after cc-beta
## Billing
internal
build  Dec 1 .. Dec 12    billing  done
## Payments LITE
internal
build  Dec 19 .. Jan 2    lite

# Direct debit
## Legal approval  blocked "Legal hasn't signed off"
internal
wait   Dec 4 .. Dec 17    legal
## EFT PAD CA
ga     Feb 1              ga-ca  after legal

// Work log. Delete a line to take it out.
note delivered  on Dec 8 2026  about billing as "Billing"  "Direct debits are billed"
note happened  on Dec 9 2026  about employee-cards as "Employee cards"  "First real payments with Google Wallet"  inreport
note delivered  on Dec 7 2026  topic "Security"  "Patched Rack"
note problem  on Dec 7 2026  topic "Security"  "No jump host"  need "Read-only Airwallex keys"
note problem  on Dec 3 2026  about legal-approval as "Legal approval"  "Legal hasn't signed off"  need "An answer from Legal"
note decided  on Dec 10 2026  about company-cards as "Company cards"  "Keep SCA"  logonly
note moved  on Dec 14 2026  about employee-cards as "Employee cards"  phase apple named "Apple Pay approval"  from Nov 21 2026 .. Dec 4 2026  to Dec 19 2026 .. Feb 9 2027  "Needs an NDA first"
note moved  on Dec 8 2026  about payments-lite as "Payments LITE"  phase lite named "Payments LITE Build"  from Dec 6 2026 .. Dec 15 2026  to Dec 19 2026 .. Jan 2 2027  "Busy"
note moved  on Dec 14 2026  about eft-pad-ca as "EFT PAD CA"  phase ga-ca named "EFT PAD CA General availability"  from Dec 14 2026  to Feb 1 2027  "Still blocked by Legal"
`;
const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;
const WEEK = day('2026-12-07');
const d = parse(PLAN);
const issues = computeIssues(d);

describe('releases', () => {
  const r = goalReport(d, WEEK, issues);

  it('lists every open launch customers will hear about, by date', () => {
    expect(r.releases.map((x) => [x.title, x.date])).toEqual([['Company cards', '18 Jan'], ['EFT PAD CA', '1 Feb'], ['Employee cards', '24 Feb']]);
  });

  it('suggests each launch’s light from what it waits on, and says why', () => {
    const [cc, ca, ec] = r.releases;
    expect(cc).toMatchObject({ status: 'on-track', chosen: false });
    expect(ca).toMatchObject({ status: 'at-risk', why: 'It waits on Legal approval, which is blocked.' });
    // Its beta starts before Apple's approval finishes.
    expect(ec!.status).toBe('at-risk');
    expect(ec!.why).toMatch(/Beta CA starts before Apple Pay approval finishes/);
  });

  it('says how far a launch moved: the date changes logged while next week is under way count', () => {
    expect(r.through).toBe(day('2026-12-14'));
    expect(r.releases[1]).toMatchObject({ was: day('2026-12-14'), shift: '7 weeks later', tone: 'later' });
  });

  it('keeps the date changes that matter to a launch, and counts the rest', () => {
    // The launch's own move is with its release.
    expect(r.dateChanges.map((c) => c.title)).toEqual([expect.stringContaining('Apple Pay approval')]);
    expect(r.moreDates).toBe(1);
    expect([...releasePath(d)]).toContain('apple');
  });
});

describe('what goes in the report for leaders', () => {
  const r = goalReport(d, WEEK, issues);
  const shown = [...r.goals, ...r.offRoadmap].flatMap((g) => g.groups.flatMap((x) => x.items.map((i) => i.text)));

  it('has deliveries on the roadmap, problems, and what the person put in; the rest stays in the log', () => {
    expect(shown).toEqual(expect.arrayContaining(['Direct debits are billed', 'First real payments with Google Wallet', 'No jump host', "Legal hasn't signed off"]));
    expect(shown).not.toContain('Patched Rack');
    expect(shown).not.toContain('Keep SCA');
    expect(r.logOnly.map((x) => x.item.text)).toEqual(expect.arrayContaining(['Patched Rack', 'Keep SCA']));
  });

  it('asks leaders for what would help', () => {
    expect(asks(d, day('2026-12-14')).map((a) => [a.about, a.need])).toEqual([['Security', 'Read-only Airwallex keys'], ['Legal approval', 'An answer from Legal']]);
  });

  it('writes and reads the choice on the note', () => {
    expect(readNotes(d).map((n) => n.report).filter(Boolean)).toEqual(['in', 'out']);
    const e = weekEntries(d, WEEK).find((x) => x.kind === 'happened')!;
    expect(inBrief(d, e, new Set())).toBe(false);
    expect(inBrief(d, e, new Set(), { report: 'in' })).toBe(true);
  });
});

describe('the review', () => {
  it('suggests a light for every initiative with open work, until the person picks one', () => {
    const r = goalReport(d, WEEK, issues);
    expect(r.reviewed).toBe(false);
    const cards = r.goals[0]!.initiatives.map((l) => [l.name, l.status, l.chosen]);
    expect(cards).toEqual([['Employee cards', 'at-risk', false], ['Company cards', 'on-track', false], ['Billing', 'done', false], ['Payments LITE', 'watch', false]]);
  });

  it('keeps what the person chose in the plan, and the report says it', () => {
    const text = saveReview(d, {
      week: WEEK, headline: 'Wallet approvals slip', summary: 'GA dates hold.',
      statuses: { 'employee-cards': 'watch', 'payments-lite': 'on-track' }, messages: { 'employee-cards': 'Apple may take until 9 Feb' },
    });
    const d2 = parse(text);
    expect(readReviews(d2)).toHaveLength(1);
    expect(text).toContain('review  week Dec 7 2026  "Wallet approvals slip"  summary "GA dates hold."  status employee-cards watch "Apple may take until 9 Feb"  status payments-lite on-track');
    // Saving again replaces it.
    expect(readReviews(parse(saveReview(d2, { week: WEEK, statuses: {} })))).toHaveLength(1);

    const r = goalReport(d2, WEEK, computeIssues(d2));
    expect(r).toMatchObject({ reviewed: true, headline: 'Wallet approvals slip', summary: 'GA dates hold.' });
    const ec = r.releases.find((x) => x.initiativeId === 'employee-cards')!;
    expect(ec).toMatchObject({ status: 'watch', chosen: true, why: 'Apple may take until 9 Feb' });
    // The app's view stays visible next to the choice.
    expect(ec.suggested.status).toBe('at-risk');
    expect(r.goals[0]).toMatchObject({ light: 'amber', why: 'Employee cards: Apple may take until 9 Feb.' });
    // A launch the app sees as fine keeps its own light, however bad the one chosen for its initiative.
    const d3 = parse(saveReview(d, { week: WEEK, statuses: { 'company-cards': 'at-risk' }, messages: { 'company-cards': 'APAC is late' } }));
    expect(goalReport(d3, WEEK, computeIssues(d3)).releases.find((x) => x.id === 'cc-ga')).toMatchObject({ status: 'on-track', chosen: false });

    const slack = reportText(d2, r);
    // A launch that moved, with the dates and why; the others keep theirs.
    expect(slack).toContain('• *EFT PAD CA ~14 Dec~ → 1 Feb');
    expect(slack).toContain('Every other launch keeps its date: ');
    expect(slack).toContain('*WE NEED YOUR HELP?*');
  });

  it('becomes the sent line when it is sent, with the launch dates, so the next report says what moved', () => {
    const d2 = parse(saveReview(d, { week: WEEK, headline: 'H', statuses: { 'employee-cards': 'watch' }, messages: { 'employee-cards': 'Apple' } }));
    const d3 = parse(addSent(d2, { on: day('2026-12-14'), week: WEEK, headline: 'H', statuses: { 'employee-cards': 'watch' }, messages: { 'employee-cards': 'Apple' }, launches: launchSnapshot(d2) }));
    expect(reviewFor(d3, WEEK)).toBeUndefined();
    const sent = sentFor(d3, WEEK)!;
    expect(sent).toMatchObject({ headline: 'H', statuses: { 'employee-cards': 'watch' }, messages: { 'employee-cards': 'Apple' } });
    expect(sent.launches).toEqual({ 'cc-ga': day('2027-01-18'), 'ec-ga': day('2027-02-24'), 'ga-ca': day('2027-02-01') });
    expect(readSent(d3)).toHaveLength(1);
    expect(goalReport(d3, WEEK, computeIssues(d3)).sentOn).toBe(day('2026-12-14'));

    // A week later the Employee cards GA moved: the next report compares with what was sent.
    const d4 = parse(d3.text.replace('ga     Feb 24             ec-ga', 'ga     Mar 3              ec-ga').replace('today 2026-12-14', 'today 2026-12-21'));
    const next = goalReport(d4, day('2026-12-14'), computeIssues(d4));
    expect(next.releases.find((x) => x.id === 'ec-ga')).toMatchObject({ was: day('2027-02-24'), shift: '1 week later' });
  });

  it('curates the report without touching the log: lines in other words, left out or added', () => {
    const r0 = goalReport(d, WEEK, computeIssues(d));
    const wallet = r0.goals.flatMap((g) => g.groups.flatMap((x) => x.items)).find((it) => it.text.startsWith('First real payments'))!;
    const d2 = parse(saveReview(d, {
      week: WEEK, statuses: {},
      say: { [wallet.ref]: 'Customers paid with Google Wallet for the first time.' },
      added: [{ kind: 'delivered', about: 'employee-cards', text: 'Card designs signed off.' }],
    }));
    expect(reviewFor(d2, WEEK)).toMatchObject({ say: { [wallet.ref]: 'Customers paid with Google Wallet for the first time.' }, added: [{ kind: 'delivered', about: 'employee-cards', text: 'Card designs signed off.' }] });
    const r = goalReport(d2, WEEK, computeIssues(d2));
    const items = r.goals.flatMap((g) => g.groups.flatMap((x) => x.items));
    expect(items.find((it) => it.ref === wallet.ref)).toMatchObject({ text: 'Customers paid with Google Wallet for the first time.', logged: wallet.text });
    expect(items.find((it) => it.added === 0)).toMatchObject({ text: 'Card designs signed off.', kind: 'delivered' });
    // The log still says what it said.
    expect(readNotes(d2).some((n) => n.text === wallet.text)).toBe(true);
    // An added line can have a topic of its own, which reads as its area.
    const d5 = parse(saveReview(d, { week: WEEK, statuses: {}, added: [{ kind: 'delivered', about: 'Support', text: 'Support can raise cases with the partner.' }] }));
    expect(reviewFor(d5, WEEK)?.added).toEqual([{ kind: 'delivered', about: 'Support', text: 'Support can raise cases with the partner.' }]);
    expect(reportBrief(goalReport(d5, WEEK, computeIssues(d5))).done.find((c) => c.item.added === 0)?.area).toBe('Support');

    const d3 = parse(saveReview(d, { week: WEEK, statuses: {}, pick: { [wallet.ref]: 'out' } }));
    const r3 = goalReport(d3, WEEK, computeIssues(d3));
    expect(r3.goals.flatMap((g) => g.groups.flatMap((x) => x.items)).some((it) => it.ref === wallet.ref)).toBe(false);
    expect(r3.logOnly.some((x) => x.item.ref === wallet.ref)).toBe(true);
  });

  it('can be reopened once it is posted: the posted line turns back into the review', () => {
    const d2 = parse(addSent(d, { on: day('2026-12-14'), week: WEEK, headline: 'H', statuses: { 'employee-cards': 'watch' }, say: { rabc: 'x' }, launches: launchSnapshot(d) }));
    expect(d2.text).toContain('posted  on Dec 14 2026  week Dec 7 2026  "H"');
    const d3 = parse(reopenReport(d2, WEEK));
    expect(sentFor(d3, WEEK)).toBeUndefined();
    expect(reviewFor(d3, WEEK)).toMatchObject({ headline: 'H', statuses: { 'employee-cards': 'watch' }, say: { rabc: 'x' } });
    expect(reviewFor(d3, WEEK)?.launches).toBeUndefined();
  });

  it('asks for every area: a light, and why for watch or at risk; it remembers the light it had before', () => {
    const goals = goalReport(d, WEEK, computeIssues(d)).goals;
    expect(areasToConfirm(goalReport(d, WEEK, computeIssues(d))).map((g) => g.id)).toEqual(goals.map((g) => g.id));
    // An earlier posted week, then this week's review.
    const prev = parse(addSent(d, { on: day('2026-12-07'), week: WEEK - 7, statuses: {}, areas: { cards: { status: 'on-track' } } }));
    const areas = Object.fromEntries(goals.map((g) => [g.id, { status: 'on-track' as const }]));
    const d2 = parse(saveReview(prev, { week: WEEK, statuses: {}, areas: { ...areas, cards: { status: 'watch' } } }));
    expect(reviewFor(d2, WEEK)?.areas?.cards).toEqual({ status: 'watch' });
    const r = goalReport(d2, WEEK, computeIssues(d2));
    const cards = r.goals.find((g) => g.id === 'cards')!;
    expect(cards.light).toBe('amber');
    expect(cards.history).toEqual([{ week: WEEK - 7, status: 'on-track' }]);
    expect(lightChange(cards)).toBe('on-track');
    expect(areaOverview(r).find((a) => a.id === 'cards')!.was).toBe('on-track');
    expect(areaOverview(r).find((a) => a.id !== 'cards')?.was).toBeUndefined();
    // Watch or at risk without a reason: not yet.
    expect(areasToConfirm(r).map((g) => g.id)).toEqual(['cards']);
    const d3 = parse(saveReview(prev, { week: WEEK, statuses: {}, areas: { ...areas, cards: { status: 'watch', why: 'Apple may take until 9 Feb' } } }));
    const r3 = goalReport(d3, WEEK, computeIssues(d3));
    expect(areasToConfirm(r3)).toEqual([]);
    // The short report says the light changed.
    expect(reportText(d3, r3)).toContain('(was on track)');
  });

  it('reads an old area line with a confidence, and writes it without one', () => {
    const d2 = parse(saveReview(d, { week: WEEK, statuses: {}, areas: { cards: { status: 'watch', why: 'Apple' } } }));
    expect(d2.text).toContain('area cards watch "Apple"');
    const old = parse(d2.text.replace('area cards watch "Apple"', 'area cards watch 75 "Apple"'));
    expect(reviewFor(old, WEEK)?.areas?.cards).toEqual({ status: 'watch', why: 'Apple' });
  });

  it('keeps what Claude suggests for an area as a suggestion: it still has to be confirmed', () => {
    const d2 = parse(saveReview(d, { week: WEEK, statuses: {}, suggest: { cards: { status: 'at-risk', why: 'Apple approval' } } }));
    expect(d2.text).toContain('suggest cards at-risk "Apple approval"');
    const r = goalReport(d2, WEEK, computeIssues(d2));
    const cards = r.goals.find((g) => g.id === 'cards')!;
    expect(cards.call).toBeUndefined();
    expect(cards.suggested).toEqual({ status: 'at-risk', why: 'Apple approval', by: 'agent' });
    expect(areasToConfirm(r).map((g) => g.id)).toContain('cards');
  });

  it('gives a launch its own light and words, and says launches with the same news once', () => {
    const d2 = parse(saveReview(d, { week: WEEK, statuses: {}, releases: {
      'ec-ga': { status: 'watch', why: 'Waits on Apple; we know by 9 Feb' },
      'cc-ga': { status: 'watch', why: 'Waits on Apple; we know by 9 Feb' },
    } }));
    expect(d2.text).toContain('release ec-ga watch "Waits on Apple; we know by 9 Feb"');
    const r = goalReport(d2, WEEK, computeIssues(d2));
    expect(r.releases.find((x) => x.id === 'ec-ga')).toMatchObject({ status: 'watch', chosen: true, why: 'Waits on Apple; we know by 9 Feb' });
    const rows = releaseRows(r.releases.filter((x) => x.id === 'ec-ga' || x.id === 'cc-ga'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.releases.map((x) => x.title)).toEqual(['Company cards', 'Employee cards']);

  });

  it('gives each area at a glance, most at risk first, and every move of work in the week', () => {
    const r = goalReport(d, WEEK, computeIssues(d));
    const areas = areaOverview(r);
    expect(areas.length).toBe(r.goals.filter((g) => g.onRoadmap).length);
    const rank = ['at-risk', 'watch', 'on-track', 'done'];
    expect(areas.map((a) => rank.indexOf(a.status))).toEqual([...areas.map((a) => rank.indexOf(a.status))].sort((x, y) => x - y));
    for (const a of areas) expect(a.why.length).toBeGreaterThan(0);
    // The Payments LITE build moved on 8 Dec, inside the week; the moves on 14 Dec are next week's.
    expect(workMoved(r).map((m) => m.what)).toContain('Payments LITE Build');
    expect(workMoved(r).map((m) => m.what)).not.toContain('Apple Pay approval');
  });

  it('does not call an area finished while an initiative has no work yet', () => {
    const d2 = parse(`plan "x"\ntoday 2026-12-14\n\n# Submission UX\n\n## Explore\nspike  Dec 4 .. Dec 11  ux-spike done\n\n## Execute\n\nnote delivered  on Dec 9 2026  by deyan  about explore  "Exploration done"\n`);
    const r = goalReport(d2, parse('plan "x"\ntoday 2026-12-07\n').today!, computeIssues(d2));
    const why = areaOverview(r)[0]!.why;
    expect(why).toBe('Explore done; Execute still to do.');
  });

  it('shares only the sections chosen', () => {
    const r = goalReport(d, WEEK, computeIssues(d));
    const all = reportText(d, r);
    expect(all).toContain('*WHERE EACH AREA IS?*');
    const some = reportText(d, r, { sections: ['done', 'help'] });
    expect(some).toContain('*WHAT WE DID?*');
    expect(some).not.toContain('*WHERE EACH AREA IS?*');
    expect(some).not.toContain('*LAUNCH DATES*');
    expect(some).not.toContain('*TO KNOW ABOUT*');
    expect(some).not.toContain('Nothing in the way');
  });

  it('lets the review say what leaders are asked for', () => {
    const r0 = goalReport(d, WEEK, computeIssues(d));
    const legal = reportSections(r0).concerns.find((c) => c.item.text === "Legal hasn't signed off")!;
    const d2 = parse(saveReview(d, { week: WEEK, statuses: {}, need: { [legal.item.ref]: 'A push from the CTO' } }));
    const r = goalReport(d2, WEEK, computeIssues(d2));
    expect(reportSections(r).concerns.find((c) => c.item.ref === legal.item.ref)!.item.need).toBe('A push from the CTO');
    // An empty ask: no ask, even though the log has one, so it is just so leaders know.
    const sec = reportSections(r0).concerns.find((c) => c.item.text === 'No jump host')!;
    const d3 = parse(saveReview(d, { week: WEEK, statuses: {}, need: { [legal.item.ref]: 'A push from the CTO', [sec.item.ref]: '' } }));
    const b = reportBrief(goalReport(d3, WEEK, computeIssues(d3)));
    expect(b.help.map((c) => c.item.ref)).toEqual([legal.item.ref]);
    expect(b.fyi.map((c) => c.item.ref)).toContain(sec.item.ref);
    // Who is asked and by when; and a line told as another kind than the log's.
    const d4 = parse(saveReview(d, { week: WEEK, statuses: {}, need: { [legal.item.ref]: 'An answer', [sec.item.ref]: '' }, ask: { [legal.item.ref]: { to: 'CTO', by: 'Fri 18 Dec' } }, kind: { [sec.item.ref]: 'waiting' } }));
    expect(d4.text).toContain(`need ${legal.item.ref} "An answer" to "CTO" by "Fri 18 Dec"`);
    expect(d4.text).toContain(`kind ${sec.item.ref} waiting`);
    const r4 = goalReport(d4, WEEK, computeIssues(d4));
    expect(reportText(d4, r4)).toContain('Ask (CTO, by Fri 18 Dec): An answer.');
    expect(reportText(d4, r4)).toContain('· Waiting:* No jump host.');
  });

  it('links words to discussions and documents, as many as a line needs', () => {
    const t = 'Legal hasn\'t accepted [liability](https://slack.com/a) under [the MSA](https://docs.example/msa).';
    expect(linkParts(t).filter((p) => p.href).map((p) => p.text)).toEqual(['liability', 'the MSA']);
    expect(plainText(t)).toBe('Legal hasn\'t accepted liability under the MSA.');
    expect(slackLinks(t)).toBe('Legal hasn\'t accepted <https://slack.com/a|liability> under <https://docs.example/msa|the MSA>.');
    const r0 = goalReport(d, WEEK, computeIssues(d));
    const legal = reportSections(r0).concerns.find((c) => c.item.text === "Legal hasn't signed off")!;
    const d2 = parse(saveReview(d, { week: WEEK, statuses: {}, say: { [legal.item.ref]: t } }));
    expect(reportText(d2, goalReport(d2, WEEK, computeIssues(d2)))).toContain('accepted <https://slack.com/a|liability> under');
  });

  it('counts a launch toward another goal with also: APAC sees the cards launch in Australia', () => {
    const plan = `plan "x"\ntoday 2026-12-14\n\nphase ga "General availability" green milestone required\nphase wait "External task" indigo hatched optional anywhere\n\n# APAC\n## Supplier payments\nga  Feb 1  apac-ga\n\n# Cards\n## Company cards\nwait  Dec 1 .. Dec 15  approval  "Airwallex approval"\nga  Jan 18  cc-uk\nga  Feb 1  cc-apac  "APAC"  after approval  also apac\n## Typo\nga  Mar 1  t1  also apcc\n`;
    const d1 = parse(plan);
    expect(d1.itemById.get('cc-apac')?.also).toEqual(['apac']);
    expect(d1.diagnostics.some((x) => x.message.includes('also apcc'))).toBe(true);
    const r = goalReport(d1, WEEK, computeIssues(d1));
    const apac = r.goals.find((g) => g.id === 'apac')!;
    expect(apac.launches!.map((l) => l.id).sort()).toEqual(['apac-ga', 'cc-apac']);
    expect(r.goals.find((g) => g.id === 'cards')!.launches!.map((l) => l.id)).toContain('cc-apac');
  });
});
