import { describe, expect, it } from 'vitest';
import { parse, dayFromYMD } from '@gantt/core';
import { nextPhase } from '../src/Chart';
import { darkTheme, lightTheme, themedColors } from '../src/theme';

const doc = parse(`plan "A"
range Jan 2027 .. Dec 2027

process "P"
phase build  "Build"  blue   solid      required
phase wait   "Wait"   indigo hatched    optional anywhere
phase beta   "Beta"   green  solid      required
phase ga     "GA"     green  milestone  required

# G
## I
build Jan 4 .. Feb 1
beta  Feb 8 .. Mar 5
ga    Mar 8
## Empty
`);

describe('double-click adds a bar, never a launch', () => {
  it('picks the bar phase after the work before the clicked day', () => {
    expect(nextPhase(doc, 'i', dayFromYMD(2027, 1, 3))!.id).toBe('beta');
    expect(nextPhase(doc, 'i', dayFromYMD(2027, 0, 1))!.id).toBe('build');
  });
  it('repeats the last bar phase after a launch, instead of adding another launch', () => {
    expect(nextPhase(doc, 'i', dayFromYMD(2027, 3, 5))!.id).toBe('beta');
    expect(nextPhase(doc, 'empty')!.id).toBe('build');
  });
});

describe('dark theme', () => {
  it('turns pale phase fills into deep tints with light text', () => {
    const c = { fill: '#DBEAFE', border: '#3B82F6', text: '#1E3A8A', soft: '#EFF6FF' };
    expect(themedColors(c, lightTheme)).toBe(c);
    const d = themedColors(c, darkTheme);
    const lum = (h: string) => [1, 3, 5].reduce((s, i) => s + parseInt(h.slice(i, i + 2), 16), 0);
    expect(lum(d.fill)).toBeLessThan(lum(c.fill));
    expect(lum(d.text)).toBeGreaterThan(lum(d.fill) + 300);
  });
});
