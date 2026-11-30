import { describe, expect, it } from 'vitest';
import { addQuestion, deleteItem, insertItem, moveItem, parse, removeQuestion, setDescription, setQuestion } from '../src';

const PLAN = 'plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 29  b\nga Feb 1  g  after b\n## J\nbeta Mar 1 .. Mar 26  j\n';

describe('questions', () => {
  it('reads open and answered questions about an item', () => {
    const d = parse(PLAN.replace('after b\n', 'after b\n  question g "Which markets first?"\n  question g "Does Apple review it again?"  answer "No, once is enough"\n'));
    expect(d.diagnostics).toEqual([]);
    expect(d.itemById.get('g')!.questions).toEqual([
      { text: 'Which markets first?', line: 7 },
      { text: 'Does Apple review it again?', answer: 'No, once is enough', line: 8 },
    ]);
  });

  it('warns about a question on an id that is not there, or with no text', () => {
    const d = parse(PLAN + 'question nope "Why?"\nquestion g\n');
    expect(d.diagnostics.map((x) => x.message)).toEqual([expect.stringContaining('no item has the id "nope"'), expect.stringContaining('needs the question in quotes')]);
  });

  it('adds a question under its item, giving the item an id first if it has none', () => {
    const a = addQuestion(parse(PLAN), 'g', 'Which "markets" first?');
    expect(a.text.split('\n')[7]).toBe(`  question g  "Which 'markets' first?"`);
    const b = addQuestion(parse(a.text), 'g', 'Who signs it off?');
    expect(parse(b.text).itemById.get('g')!.questions.map((q) => q.text)).toEqual(["Which 'markets' first?", 'Who signs it off?']);
    const plain = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n# G\n## I\nbuild Jan 4 .. Jan 29\n');
    const c = addQuestion(plain, plain.items[0]!.id, 'How big is it?');
    const d = parse(c.text);
    expect(d.itemById.get(c.id)!.explicitId).toBe(true);
    expect(d.itemById.get(c.id)!.questions).toHaveLength(1);
  });

  it('answering resolves a question, clearing the answer opens it again, and it can be removed', () => {
    const t = addQuestion(parse(PLAN), 'g', 'Which markets first?').text;
    const answered = setQuestion(parse(t), 'g', 0, { answer: 'UK and Ireland' });
    expect(answered.split('\n')[7]).toBe('  question g  "Which markets first?"  answer "UK and Ireland"');
    expect(parse(answered).itemById.get('g')!.questions[0]!.answer).toBe('UK and Ireland');
    expect(parse(setQuestion(parse(answered), 'g', 0, { answer: null })).itemById.get('g')!.questions[0]!.answer).toBeUndefined();
    expect(removeQuestion(parse(answered), 'g', 0)).toBe(PLAN);
  });

  it('questions move and go with their item, and new phases go after them', () => {
    const t = addQuestion(parse(PLAN), 'g', 'Which markets first?').text;
    const moved = moveItem(parse(t), 'g', parse(t).initiatives[1]!.id).text;
    const lines = moved.split('\n');
    expect(lines[lines.indexOf(lines.find((l) => l.startsWith('ga'))!) + 1]).toContain('question g');
    expect(parse(moved).itemById.get('g')!.questions).toHaveLength(1);
    expect(deleteItem(parse(t), 'g')).not.toContain('question');
    const d = parse(t);
    const added = insertItem(d, d.initiatives[0]!.id, { phase: 'beta', start: d.itemById.get('g')!.start + 7, end: d.itemById.get('g')!.start + 20 });
    const al = added.text.split('\n');
    expect(al.findIndex((l) => l.includes(added.id))).toBe(al.findIndex((l) => l.includes('question g')) + 1);
  });
});

describe('descriptions', () => {
  const P = 'plan "A"\nrange Jan 2027 .. Jun 2027\n\n# Cards everywhere\n> Pay with your card wherever you shop.\n## Wallets\n> Add cards to Apple and Google wallets\n> from the app.\nbuild Jan 4 .. Jan 29  b\n';
  it('reads a description under a goal and an initiative, joining its lines', () => {
    const d = parse(P);
    expect(d.diagnostics).toEqual([]);
    expect(d.visions[0]!.description).toBe('Pay with your card wherever you shop.');
    expect(d.initiatives[0]!.description).toBe('Add cards to Apple and Google wallets from the app.');
    expect(d.items).toHaveLength(1);
  });

  it('warns about a description that is not under a heading', () => {
    expect(parse(P + '> Stray\n').diagnostics.map((x) => x.message)).toEqual([expect.stringContaining('right under the heading')]);
  });

  it('sets, replaces and removes a description', () => {
    const d = parse(P);
    const t = setDescription(d, `#${d.initiatives[0]!.id}`, 'Wallets for  everyone');
    expect(t.split('\n').slice(5, 8)).toEqual(['## Wallets', '> Wallets for everyone', 'build Jan 4 .. Jan 29  b']);
    expect(parse(setDescription(parse(t), `#${d.initiatives[0]!.id}`, null)).initiatives[0]!.description).toBeUndefined();
    const g = setDescription(parse('plan "A"\n# G\n## I\n'), '@g', 'Why it matters');
    expect(g).toBe('plan "A"\n# G\n> Why it matters\n## I\n');
  });

  it('a new phase in an empty initiative goes under its description', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n# G\n## I\n> About it\n');
    const r = insertItem(d, d.initiatives[0]!.id, { phase: 'build', start: d.refDay + 10, end: d.refDay + 20 });
    expect(r.text.split('\n')[4]).toBe('> About it');
    expect(parse(r.text).initiatives[0]!.description).toBe('About it');
  });
});
