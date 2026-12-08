import { describe, expect, it } from 'vitest';
import {
  addDependency, addInitiative, addPhase, addVision, deleteInitiative, deleteItem, deleteVision, insertItem, moveInitiative, moveVision, moveVisionBy, moveInitiativeBy, moveItem, moveItemBy, setItemLane, ownLabel, itemTitle,
  parse, removeDependency, removePhase, renameInitiative, renameVision, setBufferRule, setInitiativeWindow, setItemBy,
  setItemLabel, setPhase, dayFromYMD, setBlocked,
} from '../src';

const TEXT = `plan "Shop"
range Aug 2026 .. Jun 2027
today 2026-11-27
rule buffer 2w before launch

process "Build → Launch"
phase build   "Build"   blue   solid     required
phase wait    "Wait"    indigo hatched   optional anywhere
phase launch  "Launch"  green  milestone required

# Checkout
## Wallets  lanes one  blocked "Legal"
build   Sep 7 .. Oct 16   wallets-build  // the first cut
wait    Oct 19 .. Nov 13
launch  Jan 14            wallets-launch  after wallets-build  fixed

## Reorder
build   Aug 3 .. Aug 21   reorder-build  done

# Undecided
## Lockers  maybe
`;

const doc = parse(TEXT);
const clean = (t: string) => expect(parse(t).diagnostics).toEqual([]);

describe('authoring', () => {
  it('labels an item and keeps its comment', () => {
    const t = setItemLabel(doc, 'wallets-build', 'First "cut"');
    clean(t);
    expect(t).toContain(`build   Sep 7 .. Oct 16   wallets-build  "First 'cut'"  // the first cut`);
    expect(parse(setItemLabel(parse(t), 'wallets-build', '')).itemById.get('wallets-build')!.label).toBeUndefined();
  });

  it('sets who a wait is on', () => {
    const wait = doc.items.find((i) => i.phase === 'wait')!;
    const t = setItemBy(doc, wait.id, 'Apple');
    clean(t);
    expect(parse(t).items.find((i) => i.phase === 'wait')!.by).toBe('Apple');
  });

  it('adds a dependency, giving the other item an id and moving this one later', () => {
    const wait = doc.items.find((i) => i.phase === 'wait')!;
    const t = addDependency(doc, 'wallets-launch', wait.id);
    clean(t);
    const d = parse(t);
    const w = d.items.find((i) => i.phase === 'wait')!;
    expect(w.explicitId).toBe(true);
    expect(d.itemById.get('wallets-launch')!.after).toEqual(['wallets-build', w.id]);
    const t2 = removeDependency(d, 'wallets-launch', 'wallets-build');
    expect(parse(t2).itemById.get('wallets-launch')!.after).toEqual([w.id]);
  });

  it('moves an item that now starts too early', () => {
    const t = insertItem(doc, 'reorder', { phase: 'launch', start: dayFromYMD(2026, 7, 15), end: dayFromYMD(2026, 7, 15) });
    const d = parse(t.text);
    const moved = addDependency(d, t.id, 'wallets-build');
    expect(parse(moved).itemById.get(t.id)!.start).toBe(dayFromYMD(2026, 9, 17));
  });

  it('inserts a phase after an initiative’s last line, with an id', () => {
    const r = insertItem(doc, 'wallets', { phase: 'build', start: dayFromYMD(2027, 0, 18), end: dayFromYMD(2027, 1, 12), after: ['wallets-launch'] });
    clean(r.text);
    const d = parse(r.text);
    const it = d.itemById.get(r.id)!;
    expect(it.initiativeId).toBe('wallets');
    expect(it.after).toEqual(['wallets-launch']);
    expect(it.line).toBe(doc.itemById.get('wallets-launch')!.line + 1);
    const empty = insertItem(parse(addInitiative(doc, 'checkout', 'Gift cards').text), 'gift-cards', { phase: 'build', start: dayFromYMD(2027, 2, 1), end: dayFromYMD(2027, 2, 20) });
    expect(parse(empty.text).initiatives.find((i) => i.id === 'gift-cards')!.items).toHaveLength(1);
  });

  it('deletes an item and the links to it', () => {
    const t = deleteItem(doc, 'wallets-build');
    clean(t);
    expect(parse(t).itemById.get('wallets-launch')!.after).toEqual([]);
  });

  it('adds, renames, moves and deletes initiatives and goals', () => {
    const a = addInitiative(doc, 'checkout', 'Gift cards');
    clean(a.text);
    const d = parse(a.text);
    const gift = d.initiatives.find((i) => i.line === a.line)!;
    expect(gift.title).toBe('Gift cards');
    expect(gift.visionId).toBe('checkout');

    const r = renameInitiative(doc, 'wallets', 'Apple Pay');
    expect(r).toContain('## Apple Pay  lanes one  blocked "Legal"');
    expect(parse(setBlocked(parse(r), 'apple-pay', null)).initiatives[0]!.title).toBe('Apple Pay');

    const v = addVision(doc, 'Grow');
    clean(v.text);
    expect(parse(v.text).visions.map((x) => x.title)).toEqual(['Checkout', 'Grow', 'Undecided']);
    expect(parse(renameVision(doc, 'checkout', 'Pay')).visions[0]!.title).toBe('Pay');

    const m = moveInitiative(doc, 'reorder', 'undecided');
    clean(m);
    expect(parse(m).initiatives.find((i) => i.id === 'reorder')!.visionId).toBe('undecided');

    const del = deleteInitiative(doc, 'wallets');
    clean(del);
    expect(parse(del).initiatives.map((i) => i.id)).toEqual(['reorder', 'lockers']);
    expect(parse(deleteVision(doc, 'checkout')).visions.map((x) => x.title)).toEqual(['Undecided']);
  });

  it('sets a timeframe, which also commits an undecided initiative', () => {
    const t = setInitiativeWindow(doc, 'lockers', { start: dayFromYMD(2027, 3, 1), end: dayFromYMD(2027, 5, 30) });
    clean(t);
    const ini = parse(t).initiatives.find((i) => i.id === 'lockers')!;
    expect(ini.maybe).toBeUndefined();
    expect(ini.window).toMatchObject({ start: dayFromYMD(2027, 3, 1), end: dayFromYMD(2027, 5, 30) });
    expect(parse(setInitiativeWindow(parse(t), 'lockers', null)).initiatives.find((i) => i.id === 'lockers')!.window).toBeUndefined();
  });

  it('edits the process', () => {
    const t = setPhase(doc, 'build', { name: 'Make', color: 'teal', required: false });
    clean(t);
    expect(parse(t).phaseById.get('build')).toMatchObject({ name: 'Make', color: 'teal', required: false });
    const a = addPhase(doc, { name: 'Beta', color: 'teal' });
    const d = parse(a.text);
    expect(d.phases.map((p) => p.id)).toEqual(['build', 'wait', 'beta', 'launch']);
    expect(parse(removePhase(d, 'beta')).phases.map((p) => p.id)).toEqual(['build', 'wait', 'launch']);
    expect(() => removePhase(doc, 'build')).toThrow();
    // A plan on the default process gets its phases written out first.
    const bare = parse('plan "A"\n\n# V\n## I\nbuild Jan 4 .. Feb 1\n');
    const named = setPhase(bare, 'build', { name: 'Make' });
    expect(parse(named).phaseById.get('build')!.name).toBe('Make');
    expect(parse(named).items).toHaveLength(1);
  });

  it('sets and removes the buffer rule', () => {
    expect(parse(setBufferRule(doc, { days: 21, phase: 'launch' })).rules[0]!.days).toBe(21);
    expect(parse(setBufferRule(doc, null)).rules).toEqual([]);
    expect(parse(setBufferRule(parse('plan "A"\nrange Aug 2026 .. Jun 2027\n'), { days: 7, phase: 'ga' })).rules[0]!.phase).toBe('ga');
  });

  it('moves a goal, and keeps Undecided at the bottom', () => {
    const d = parse('plan "A"\n\n# One\n## a\nbuild Jan 4 .. Feb 1\n\n# Two\n## b\nbuild Jan 4 .. Feb 1\n\n# Ideas\n## c  maybe\n\n# Three\n## d\nbuild Jan 4 .. Feb 1\n');
    const id = (title: string) => d.visions.find((v) => v.title === title)!.id;
    const titles = (t: string) => parse(t).visions.map((v) => v.title);
    expect(titles(moveVision(d, id('Three'), id('One')))).toEqual(['Three', 'One', 'Two', 'Ideas']);
    // Last means after the last goal; Undecided is drawn at the bottom wherever it is in the file.
    expect(titles(moveVision(d, id('One'), null))).toEqual(['Two', 'Ideas', 'Three', 'One']);
    expect(titles(moveVision(d, id('One'), id('Ideas')))).toEqual(['Two', 'Ideas', 'Three', 'One']);
    // Undecided itself doesn't move.
    expect(moveVision(d, id('Ideas'), id('One'))).toBe(d.text);
    expect(parse(moveVision(d, id('Three'), id('One'))).items).toHaveLength(3);
    expect(titles(moveVisionBy(d, id('Two'), -1)!)).toEqual(['Two', 'One', 'Ideas', 'Three']);
    expect(titles(moveVisionBy(d, id('Two'), 1)!)).toEqual(['One', 'Ideas', 'Three', 'Two']);
    expect(moveVisionBy(d, id('One'), -1)).toBeNull();
    expect(moveVisionBy(d, id('Three'), 1)).toBeNull();
  });

  it('reorders initiatives within a goal and across goals', () => {
    const d = parse('plan "A"\n\n# One\n## a\nbuild Jan 4 .. Feb 1\n## b\nbuild Jan 4 .. Feb 1\n## c\nbuild Jan 4 .. Feb 1\n\n# Two\n## x\nbuild Jan 4 .. Feb 1\n');
    const id = (t: string) => d.initiatives.find((i) => i.title === t)!.id;
    const shape = (t: string) => parse(t).visions.map((v) => `${v.title}: ${v.initiatives.map((i) => i.title).join(' ')}`);
    expect(shape(moveInitiative(d, id('c'), d.visions[0]!.id, id('a')))).toEqual(['One: c a b', 'Two: x']);
    expect(shape(moveInitiative(d, id('a'), d.visions[0]!.id, null))).toEqual(['One: b c a', 'Two: x']);
    expect(shape(moveInitiative(d, id('b'), d.visions[1]!.id, id('x')))).toEqual(['One: a c', 'Two: b x']);
    expect(shape(moveInitiativeBy(d, id('b'), -1)!)).toEqual(['One: b a c', 'Two: x']);
    expect(shape(moveInitiativeBy(d, id('b'), 1)!)).toEqual(['One: a c b', 'Two: x']);
    expect(moveInitiativeBy(d, id('a'), -1)).toBeNull();
    expect(moveInitiative(d, id('a'), d.visions[0]!.id, id('b'))).toBe(d.text);
    expect(parse(moveInitiative(d, id('c'), d.visions[0]!.id, id('a'))).items).toHaveLength(4);
  });

  it('adds a phase on the line that was chosen', () => {
    const d = parse('plan "A"\n\n# G\n## Push\nbuild Jan 4 .. Feb 1  pb\n');
    const r = insertItem(d, 'push', { phase: 'build', start: dayFromYMD(2027, 0, 11), end: dayFromYMD(2027, 0, 25), lane: 2 });
    const added = parse(r.text).itemById.get(r.id)!;
    expect(added.lane).toBe(2);
    expect(parse(r.text).diagnostics ?? []).toEqual([]);
    // The top line is where things go anyway, so it isn't written.
    const top = insertItem(d, 'push', { phase: 'build', start: dayFromYMD(2027, 1, 8), end: dayFromYMD(2027, 1, 20), lane: 1 });
    expect(parse(top.text).itemById.get(top.id)!.lane).toBeUndefined();
  });
  it('pins a phase to a line, and moves it into another initiative', () => {
    const d = parse('plan "A"\n\n# G\n## Push\nbuild Jan 4 .. Feb 1  pb\nwait Feb 2 .. Feb 12  apple  "Apple Pay approval"  by Apple  after pb\n## Employee\nbeta Mar 1 .. Mar 20  eb  after apple\n');
    const pinned = parse(setItemLane(d, 'apple', 2));
    expect(pinned.itemById.get('apple')!.lane).toBe(2);
    expect(pinned.lines[pinned.itemById.get('apple')!.line]).toContain('lane 2');
    expect(parse(setItemLane(pinned, 'apple', null)).itemById.get('apple')!.lane).toBeUndefined();
    const r = moveItem(pinned, 'apple', 'employee');
    const m = parse(r.text);
    const a = m.itemById.get('apple')!;
    expect(m.initiatives.find((i) => i.id === a.initiativeId)!.title).toBe('Employee');
    expect([a.start, a.end, a.by, a.lane, a.after]).toEqual([pinned.itemById.get('apple')!.start, pinned.itemById.get('apple')!.end, 'Apple', 2, ['pb']]);
    expect(m.itemById.get('eb')!.after).toEqual(['apple']);
    expect(m.diagnostics ?? []).toEqual([]);
  });

  it('reorders phases, within an initiative and into another', () => {
    const d = parse('plan "A"\n\n# G\n## Mobile\nbuild Jan 4 .. Jan 15  req  "Requesting"\nbuild Jan 4 .. Jan 22  "Consent"\nbuild Jan 11 .. Jan 29  rfi  "RFIs"\nbuild Jan 18 .. Feb 5  "RFI Graph API"\n## Push\nbuild Jan 4 .. Jan 29  pb\n## Employee\nbeta Mar 1 .. Mar 20  eb  after rfi\n');
    const names = (t: string, ini: string) => parse(t).initiatives.find((i) => i.title === ini)!.items.map((x) => x.label ?? x.phase);
    const graph = d.items.find((x) => x.label === 'RFI Graph API')!.id;
    const up = moveItemBy(d, graph, -1)!;
    expect(names(up.text, 'Mobile')).toEqual(['Requesting', 'Consent', 'RFI Graph API', 'RFIs']);
    expect(names(moveItem(d, graph, 'mobile', 'req').text, 'Mobile')).toEqual(['RFI Graph API', 'Requesting', 'Consent', 'RFIs']);
    const across = moveItem(d, 'rfi', 'push', 'pb').text;
    expect(names(across, 'Push')).toEqual(['RFIs', 'build']);
    expect(parse(across).itemById.get('eb')!.after).toEqual(['rfi']);
    expect(moveItemBy(d, 'req', -1)).toBeNull();
    expect(parse(up.text).items).toHaveLength(d.items.length);
  });

  it('a phase named like its initiative shows its type instead', () => {
    const d = parse('plan "A"\n\n# G\n## Company cards\nbuild Jan 4 .. Jan 29  "Company cards"\nbeta Feb 1 .. Feb 26  "company  cards"\nga Mar 1  "Launch day"\n');
    expect(d.items.map((it) => ownLabel(d, it))).toEqual([undefined, undefined, 'Launch day']);
    expect(itemTitle(d, d.items[1]!)).toBe('Company cards Beta');
  });
});
