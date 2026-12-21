import { wordDiff } from '../model/wordDiff';
import type { Alert, HistoryEntry } from '../types';

/** What changed in the text since the previous version, word by word, no interpretation. */
export function TextDiff({ alert, entry }: { alert: Alert; entry: HistoryEntry }) {
  if (!entry.change?.text_changed) return null;
  const prev = alert.history.filter((x) => x.revision < entry.revision && x.status !== 'withdrawn').at(-1);
  if (!prev) return null;
  return (
    <details className="diff">
      <summary>Pokaż zmiany w treści</summary>
      <p>
        {wordDiff(prev.text, entry.text).map((p, i) =>
          p.op === 'same' ? <span key={i}>{p.text}</span> : p.op === 'add' ? <ins key={i}>{p.text}</ins> : <del key={i}>{p.text}</del>,
        )}
      </p>
      <p className="diff__legend">
        <ins>dodane</ins> <del>usunięte</del> · porównanie słowo po słowie z wersją {prev.revision}, bez interpretacji
      </p>
    </details>
  );
}
