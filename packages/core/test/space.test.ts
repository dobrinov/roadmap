import { describe, expect, test } from 'vitest';
import { buildCompany, companyIssues, computeIssues, describeDateChange, newSpaceText, parse, parseSpace, splitCompanyId, teamIdFor } from '../src/index';
import { SAMPLE_COMPANY } from './fixtures';

const load = (spaceText = SAMPLE_COMPANY['company.planspace']!, files: Record<string, string> = SAMPLE_COMPANY) => {
  const space = parseSpace(spaceText);
  return buildCompany(space, space.teams.map((ref) => ({ ref, doc: files[ref.path] !== undefined ? parse(files[ref.path]!) : null, error: files[ref.path] === undefined ? 'missing' : undefined })));
};

describe('company view', () => {
  test('parses the space file', () => {
    const s = parseSpace(SAMPLE_COMPANY['company.planspace']!);
    expect(s.title).toBe('Company roadmap');
    expect(s.teams.map((t) => [t.id, t.path, t.name])).toEqual([
      ['payments', 'payments-h2.plan', 'Payments'], ['platform', 'platform.plan', 'Platform'],
      ['mobile', 'mobile.plan', 'Mobile'], ['data', 'data.plan', 'Data'],
    ]);
    expect(s.diagnostics).toEqual([]);
    expect(parseSpace('team x').diagnostics[0]!.message).toMatch(/needs the path/);
    expect(parseSpace('nonsense here').diagnostics[0]!.message).toMatch(/Expected "team/);
  });

  test('goals keep their names and stay with their plan, ids are namespaced', () => {
    const c = load();
    expect(c.problems).toEqual([]);
    // Every goal from every plan is there, grouped by plan in the space's order.
    const goals = c.teams.flatMap((t) => t.doc!.visions.filter((v) => v.initiatives.length).map((v) => v.title));
    expect(c.doc.visions.map((v) => v.title)).toEqual(goals);
    expect(c.plans.map((p) => p.team)).toEqual(c.teams.filter((t) => t.doc).map((t) => t.ref.id));
    expect(c.plans.flatMap((p) => p.visionIds)).toEqual(c.doc.visions.map((v) => v.id));
    expect(c.doc.visions.map((v) => v.title)).toContain('Cards that work everywhere');
    // Each initiative knows its plan, and a goal from one plan can open it.
    expect(c.teamNames.get('payments')).toBe('Payments');
    const cards = c.doc.visions.find((v) => v.title === 'Cards that work everywhere')!;
    expect(c.teamOfVision.get(cards.id)).toBe('payments');
    expect(c.doc.itemById.has('payments--region-ga')).toBe(true);
    expect(splitCompanyId('payments--region-ga')).toEqual({ team: 'payments', id: 'region-ga' });
    const ini = c.doc.initiatives.find((i) => i.title === 'AU data residency')!;
    expect(c.initiativeOrigin.get(ini.id)).toEqual({ team: 'platform', id: 'au-data-residency' });
    // Shared phases are merged into one key entry.
    expect(c.doc.phases.filter((p) => p.name === 'Build')).toHaveLength(1);
  });

  test('the company text names each plan above its goals, so exports show it too', () => {
    const c = load();
    expect(c.text).toContain('section "Payments"');
    const again = parse(c.text);
    expect(again.diagnostics).toEqual([]);
    expect(again.sections.map((x) => [x.title, x.visionIds])).toEqual(c.plans.map((p) => [p.name, p.visionIds]));
  });

  test('cross-team links resolve to items and to initiatives', () => {
    const c = load();
    expect(c.doc.itemById.get('payments--region-ga')!.after).toContain('platform--au-region');
    // "after payments:virtual-cards" waits for that initiative's last item.
    expect(c.doc.itemById.get('data--fraud-discovery')!.after).toEqual(['payments--vc-ga']);
  });

  test('cross-team clashes show up as issues', () => {
    const c = load();
    const titles = computeIssues(c.doc).map((i) => i.title);
    expect(titles).toContain('Add cards to wallets from the app Build starts before Apple Pay approval finishes');
  });

  test('missing plans and broken links are reported, not fatal', () => {
    const files = { ...SAMPLE_COMPANY };
    delete files['data.plan'];
    files['mobile.plan'] = files['mobile.plan']!.replace('payments:apple-pay', 'payments:nope');
    const c = load(undefined, files);
    expect(c.problems.map((p) => p.message).join('\n')).toMatch(/Data: missing/);
    expect(c.problems.map((p) => p.message).join('\n')).toMatch(/after payments:nope/);
    expect(c.doc.initiatives.length).toBeGreaterThan(0);
  });

  test('goals with the same name in two plans stay apart, each with its plan', () => {
    const files = { ...SAMPLE_COMPANY };
    files['platform.plan'] = files['platform.plan']!.replace('# Run where our customers are', '# Cards that work everywhere');
    const c = load(undefined, files);
    const g = c.doc.visions.filter((v) => v.title === 'Cards that work everywhere');
    expect(g).toHaveLength(2);
    expect(new Set(g.map((v) => v.id)).size).toBe(2);
    expect(g.map((v) => c.teamOfVision.get(v.id)).sort()).toEqual(['payments', 'platform']);
  });

  test('new space text round-trips', () => {
    const t = newSpaceText('Acme', [{ id: teamIdFor('Payments H2.plan'), path: 'Payments H2.plan', name: 'Payments' }, { id: 'ops', path: 'ops.plan' }]);
    const s = parseSpace(t);
    expect(s.title).toBe('Acme');
    expect(s.teams.map((x) => [x.id, x.path, x.name])).toEqual([['payments-h2', 'Payments H2.plan', 'Payments'], ['ops', 'ops.plan', undefined]]);
    expect(teamIdFor('ops.plan', ['ops'])).toBe('ops-2');
  });
});

/** Two small teams: Growth's fixed launch waits on Regulatory's ready gate. */
const TWO = (growth: string, reg: string, space = '') => ({
  'company.planspace': `space "Example"\n${space}team growth growth.plan "Growth"\nteam reg reg.plan "Regulatory"\n`,
  'growth.plan': `plan "Growth"\ntoday 2027-05-03\n${growth}\nphase build "Build" blue solid required\nphase ga "GA" green milestone required\n\n# UK\n## UK public launch\nbuild Apr 1 2027 .. May 20 2027 uk-build\nga Jun 4 2027 uk-launch "UK public launch event" after reg:uk-ready fixed\n`,
  'reg.plan': `plan "Regulatory"\ntoday 2027-05-03\n${reg}\nphase review "Review" violet solid\nphase gate "Ready" amber milestone\n\n# Licences\n## UK licence\nreview Apr 1 2027 .. May 25 2027 uk-review\ngate May 28 2027 uk-ready after uk-review\n`,
});
const loadTwo = (files: Record<string, string>) => load(files['company.planspace'], files);

describe('company rules and risks', () => {
  test("a team's buffer rule applies to its own work, and counts another team's work it waits on", () => {
    const c = loadTwo(TWO('rule buffer 2w before ga', ''));
    expect(c.problems).toEqual([]);
    expect(c.doc.rules).toEqual([expect.objectContaining({ kind: 'buffer', days: 14, phase: 'ga', team: 'growth' })]);
    const buffer = computeIssues(c.doc).filter((i) => i.kind === 'buffer');
    expect(buffer.map((i) => i.itemId)).toEqual(['growth--uk-launch']);
  });

  test("one team's rule doesn't apply to another team's phase of the same name", () => {
    const files = TWO('', 'rule buffer 2w before ga');
    files['reg.plan'] = files['reg.plan'].replace('phase gate "Ready" amber milestone', 'phase gate "Ready" amber milestone\nphase ga "GA" green milestone required');
    const c = loadTwo(files);
    expect(c.doc.rules.map((r) => r.team)).toEqual(['reg']);
    expect(computeIssues(c.doc).filter((i) => i.kind === 'buffer')).toEqual([]);
  });

  test('a rule in the planspace applies to every team, and its phase must exist somewhere', () => {
    const s = parseSpace('space "X"\nrule buffer 3w before ga\nteam a a.plan\n');
    expect(s.diagnostics).toEqual([]);
    expect(s.rules).toEqual([expect.objectContaining({ days: 21, phase: 'ga' })]);
    const c = loadTwo(TWO('rule buffer 1w before ga', '', 'rule buffer 2w before ga\n'));
    // The longer of the two is asked for, once.
    expect(c.doc.rules.map((r) => [r.team, r.days])).toEqual([['growth', 14]]);
    const bad = loadTwo(TWO('', '', 'rule buffer 2w before launch\n'));
    expect(bad.problems).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringMatching(/line 2: rule: no team plan has a phase "launch"/) })]);
  });

  test('a clash between teams is reported to both, and counted once', () => {
    const files = TWO('', '');
    files['reg.plan'] = files['reg.plan'].replace('May 28 2027 uk-ready', 'Jun 10 2027 uk-ready');
    const c = loadTwo(files);
    const issues = companyIssues(c);
    const dep = issues.find((i) => i.kind === 'dependency' && !i.causeOf)!;
    expect(dep.itemId).toBe('growth--uk-launch');
    const mirror = issues.find((i) => i.causeOf === dep.id)!;
    expect(mirror).toMatchObject({ itemId: 'reg--uk-ready', severity: 'error' });
    expect(mirror.title).toBe('UK licence Ready puts UK public launch event (Growth) at risk');
    expect(c.initiativeOrigin.get(mirror.initiativeId!)).toEqual({ team: 'reg', id: 'uk-licence' });
  });

  test('missing-phase notes stay with each team, and phases keep whether they are required', () => {
    const files = TWO('', '');
    files['growth.plan'] += '\n## Referral scheme\nbuild Jun 1 2027 .. Jun 30 2027 ref-build\n';
    const c = loadTwo(files);
    expect(c.doc.phases.map((p) => [p.id, p.required])).toEqual([['build', true], ['ga', true], ['review', false], ['gate', false]]);
    expect(computeIssues(c.doc).some((i) => i.kind === 'missing-phase')).toBe(true);
    expect(companyIssues(c).some((i) => i.kind === 'missing-phase')).toBe(false);
  });

  test("each team's date log rolls up, naming the team", () => {
    const files = TWO('', '');
    files['growth.plan'] += '\nmoved uk-launch  May 21 2027  to  Jun 4 2027  on Apr 2 2027\n';
    files['reg.plan'] += '\nmoved uk-ready  May 14 2027  to  May 28 2027  on Apr 3 2027\n';
    const c = loadTwo(files);
    expect(c.problems).toEqual([]);
    expect(c.doc.dateChanges.map((d) => d.id)).toEqual(['growth--uk-launch', 'reg--uk-ready']);
    const v = describeDateChange(c.doc, c.doc.dateChanges[0]!);
    expect(v.title).toBe('UK public launch event (Growth)');
    expect(v.shift).toBe('2 weeks later');
    // Each line in the company log knows where it came from (to take it out of the team's plan).
    const reg = c.doc.dateChanges[1]!;
    expect(c.dateChangeOrigin.get(reg.line)).toEqual({ team: 'reg', line: parse(files['reg.plan']).dateChanges[0]!.line });
  });

  test("a planspace today that differs from a plan's is a warning that says which one wins", () => {
    const c = loadTwo(TWO('', '', 'today 2027-02-15\n'));
    expect(c.doc.today).toBe(parseSpace('today 2027-02-15').today);
    expect(c.problems).toHaveLength(2);
    expect(c.problems[0]).toMatchObject({ team: 'growth', severity: 'warning' });
    expect(c.problems[0]!.message).toMatch(/^growth\.plan says today is .*2027, but the company view uses .*2027 \(from the company view’s today line\)/);
    // Plans that agree, with no today in the planspace: nothing to say.
    expect(loadTwo(TWO('', '')).problems).toEqual([]);
  });
});
