/** The server's Database over Node's built-in SQLite (node:sqlite's DatabaseSync). */
export const sqliteDb = (db) => ({
  async all(sql, params = []) { return db.prepare(sql).all(...params).map((r) => ({ ...r })); },
  async batch(statements) {
    db.exec('BEGIN');
    try {
      for (const s of statements) db.prepare(s.sql).run(...(s.params || []));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
});
