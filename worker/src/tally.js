// Counts that must be exact: emails sent today, and guesses at a code. Runs inside one Durable Object, which handles
// one call at a time, so two people pressing Send together can't both take the last place.
// A row is a label, a number and the moment it can be forgotten. Labels are signatures, never addresses.

const DAY = 24 * 60 * 60 * 1000;
const STUCK = 60 * 1000;

export class Tally {
  constructor(storage) {
    this.storage = storage;
    this.sql = (query, ...values) => storage.sql.exec(query, ...values).toArray();
    this.sql('CREATE TABLE IF NOT EXISTS counts (label TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');
    this.sql('CREATE TABLE IF NOT EXISTS sends (id TEXT PRIMARY KEY, state TEXT NOT NULL, labels TEXT NOT NULL, at INTEGER NOT NULL)');
  }

  /** Adds one to every row, or to none of them if any is already full. Returns the full row's `name`, or ''. */
  take(rows, now) {
    return this.storage.transactionSync(() => {
      for (const { name, label, limit } of rows) {
        const [row] = this.sql('SELECT n FROM counts WHERE label = ? AND until > ?', label, now);
        if ((row?.n ?? 0) >= limit) return name;
      }
      for (const { label, until } of rows) {
        const [row] = this.sql('SELECT n FROM counts WHERE label = ? AND until > ?', label, now);
        this.sql('INSERT OR REPLACE INTO counts VALUES (?, ?, ?)', label, (row?.n ?? 0) + 1, until);
      }
      this.wake(now);
      return '';
    });
  }

  /** Reserves a place for one email. A retry of something already sent gets 'repeat' and isn't sent twice. */
  begin(id, rows, now) {
    const [known] = this.sql('SELECT state, at FROM sends WHERE id = ?', id);
    if (known?.state === 'sent') return 'repeat';
    if (known && now - known.at < STUCK) return 'busy';
    // Left over from a send that never reported back. It may have gone out, so its place stays taken.
    const full = this.take(rows, now);
    if (full) return full;
    this.sql("INSERT OR REPLACE INTO sends VALUES (?, 'started', ?, ?)", id, JSON.stringify(rows.map((r) => r.label)), now);
    return '';
  }

  /** Marks an email as sent, or gives its places back. */
  finish(id, sent) {
    this.storage.transactionSync(() => {
      if (sent) {
        this.sql("UPDATE sends SET state = 'sent' WHERE id = ?", id);
        return;
      }
      const [row] = this.sql('SELECT labels FROM sends WHERE id = ?', id);
      if (!row) return;
      for (const label of JSON.parse(row.labels)) this.sql('UPDATE counts SET n = n - 1 WHERE label = ? AND n > 0', label);
      this.sql('DELETE FROM sends WHERE id = ?', id);
    });
  }

  /** One alarm at a time. An earlier one stays as it is, or steady use would keep pushing the clean-up back. */
  async wake(now) {
    if (this.waking) return;
    this.waking = true;
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(now + DAY);
  }

  /** Forgets everything that no longer counts. Runs again a day later for as long as there's something left. */
  async sweep(now) {
    this.sql('DELETE FROM counts WHERE until <= ?', now);
    this.sql('DELETE FROM sends WHERE at <= ?', now - DAY);
    this.waking = false;
    const [{ n }] = this.sql('SELECT (SELECT COUNT(*) FROM counts) + (SELECT COUNT(*) FROM sends) AS n');
    if (n) await this.wake(now);
  }
}
