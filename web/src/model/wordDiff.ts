// Word-level difference between two versions of a text.

export type DiffPart = { op: 'same' | 'add' | 'del'; text: string };

/**
 * Word-level difference between two versions of an alert's text, so a
 * changed message shows what the issuer added and removed. Deterministic, no
 * interpretation: joining the "same" and "add" parts gives the new text.
 * Very long texts fall back to "all removed, all added".
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 1_000_000) return [{ op: 'del', text: before }, { op: 'add', text: after }];
  // Longest common subsequence, filled from the end.
  const w = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  const out: DiffPart[] = [];
  const push = (op: DiffPart['op'], text: string) => {
    const last = out.at(-1);
    if (last && last.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) push('same', a[i++]), j++;
    else if (j < b.length && (i === a.length || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) push('add', b[j++]);
    else push('del', a[i++]);
  }
  return out;
}
