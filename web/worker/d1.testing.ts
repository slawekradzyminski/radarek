// @ts-expect-error -- the Worker's types have no Node; the tests run in it.
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error -- a Vite import of the file's text.
import notices from '../migrations/0001_notices.sql?raw';
// @ts-expect-error -- as above.
import push from '../migrations/0002_push.sql?raw';
import type { Database, Statement } from './notices';

/** The real SQL on the real engine; D1 is SQLite. */
export function d1(): Database & { rows: (sql?: string) => Record<string, unknown>[] } {
  const db = new DatabaseSync(':memory:');
  db.exec(notices + push);
  const make = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...a) => make(sql, a),
    all: async <T,>() => ({ results: db.prepare(sql).all(...args) as T[] }),
  });
  return {
    prepare: (sql) => make(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        for (const s of list) await s.all();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    rows: (sql = 'SELECT * FROM notices ORDER BY recorded_at, alert, county, rank') => db.prepare(sql).all() as Record<string, unknown>[],
  };
}
