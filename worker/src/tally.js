// Two small memories that must be exact: guesses at a code, and which answers already went out. Each runs inside a
// Durable Object, which handles one call at a time, so two requests at once can't both be the first.
// Labels are signatures and random ids, never addresses.

const DAY = 24 * 60 * 60 * 1000;
const STUCK = 60 * 1000;

export class Tally {
  constructor(storage) {
    this.storage = storage;
    this.sql = (query, ...values) => storage.sql.exec(query, ...values).toArray();
    this.sql('CREATE TABLE IF NOT EXISTS counts (label TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');
    this.sql('CREATE TABLE IF NOT EXISTS sends (id TEXT PRIMARY KEY, state TEXT NOT NULL, at INTEGER NOT NULL)');
  }

  /** Adds one to every row, or to none of them if any is already full. Says whether there was room. */
  take(rows, now) {
    return this.storage.transactionSync(() => {
      const held = rows.map(({ label }) => this.sql('SELECT n FROM counts WHERE label = ? AND until > ?', label, now)[0]?.n ?? 0);
      if (rows.some(({ limit }, i) => held[i] >= limit)) return false;
      rows.forEach(({ label, until }, i) => this.sql('INSERT OR REPLACE INTO counts VALUES (?, ?, ?)', label, held[i] + 1, until));
      this.wake(now);
      return true;
    });
  }

  /** '' to go ahead, 'repeat' when it already went out, 'busy' while another try is under way. */
  begin(id, now) {
    const [known] = this.sql('SELECT state, at FROM sends WHERE id = ?', id);
    if (known?.state === 'sent') return 'repeat';
    if (known && now - known.at < STUCK) return 'busy';
    this.sql("INSERT OR REPLACE INTO sends VALUES (?, 'started', ?)", id, now);
    this.wake(now);
    return '';
  }

  finish(id, sent) {
    if (sent) this.sql("UPDATE sends SET state = 'sent' WHERE id = ?", id);
    else this.sql('DELETE FROM sends WHERE id = ?', id);
  }

  /** One alarm at a time. An earlier one stays as it is, or steady use would keep pushing the clean-up back. */
  async wake(now) {
    if (this.waking) return;
    this.waking = true;
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(now + DAY);
  }

  /** Forgets everything that no longer matters. Runs again a day later for as long as there's something left. */
  async sweep(now) {
    this.sql('DELETE FROM counts WHERE until <= ?', now);
    this.sql('DELETE FROM sends WHERE at <= ?', now - DAY);
    this.waking = false;
    const [{ n }] = this.sql('SELECT (SELECT COUNT(*) FROM counts) + (SELECT COUNT(*) FROM sends) AS n');
    if (n) await this.wake(now);
  }
}
