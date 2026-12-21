import { describe, expect, it } from 'vitest';
import { wordDiff } from './wordDiff';

describe('phase 4: word diff between versions', () => {
  const join = (parts: { op: string; text: string }[], keep: string) =>
    parts.filter((p) => p.op === 'same' || p.op === keep).map((p) => p.text).join('');
  it('marks added and removed words and rebuilds both texts', () => {
    const before = 'Wzrost stanów wody w zlewni rzeki B.';
    const after = 'Dalszy wzrost stanów wody w zlewni rzeki B, możliwe przekroczenie stanów alarmowych.';
    const d = wordDiff(before, after);
    expect(join(d, 'add')).toBe(after);
    expect(join(d, 'del')).toBe(before);
    expect(d.filter((p) => p.op === 'del').map((p) => p.text.trim())).toEqual(['Wzrost', 'B.']);
    expect(d.some((p) => p.op === 'same' && p.text.includes('stanów wody w zlewni rzeki'))).toBe(true);
  });
  it('same text has no changes', () => {
    expect(wordDiff('a b c', 'a b c')).toEqual([{ op: 'same', text: 'a b c' }]);
  });
});
