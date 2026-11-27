import { describe, expect, test } from 'vitest';
import { SAMPLE_COMPANY, buildCompany, computeIssues, newSpaceText, parse, parseSpace, splitCompanyId, teamIdFor } from '../src/index';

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

  test('teams become visions, ids are namespaced, everything parses', () => {
    const c = load();
    expect(c.problems).toEqual([]);
    expect(c.doc.visions.map((v) => v.title)).toEqual(['Payments', 'Platform', 'Mobile', 'Data']);
    expect(c.doc.itemById.has('payments--region-ga')).toBe(true);
    expect(splitCompanyId('payments--region-ga')).toEqual({ team: 'payments', id: 'region-ga' });
    const ini = c.doc.initiatives.find((i) => i.title === 'AU data residency')!;
    expect(c.initiativeOrigin.get(ini.id)).toEqual({ team: 'platform', id: 'au-data-residency' });
    // Shared phases are merged into one key entry.
    expect(c.doc.phases.filter((p) => p.name === 'Build')).toHaveLength(1);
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
    expect(c.doc.visions).toHaveLength(4);
  });

  test('new space text round-trips', () => {
    const t = newSpaceText('Acme', [{ id: teamIdFor('Payments H2.plan'), path: 'Payments H2.plan', name: 'Payments' }, { id: 'ops', path: 'ops.plan' }]);
    const s = parseSpace(t);
    expect(s.title).toBe('Acme');
    expect(s.teams.map((x) => [x.id, x.path, x.name])).toEqual([['payments-h2', 'Payments H2.plan', 'Payments'], ['ops', 'ops.plan', undefined]]);
    expect(teamIdFor('ops.plan', ['ops'])).toBe('ops-2');
  });
});
