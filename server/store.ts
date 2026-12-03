import { DatabaseSync } from 'node:sqlite';
import type { Venue } from '../shared/markets.ts';

export const COOLDOWN_MS = 60_000;
export const HOUR_MS = 60 * 60_000;
export const HOURLY_LIMIT = 4;
export const LOCK_LEASE_MS = 145_000;

export type CachedRow = { proof: string; signedAt: number };
export type Reservation = { type: 'reserved'; id: number } | { type: 'cached'; cached: CachedRow } |
  { type: 'limited'; reason: string; retryAfter: number };

export function createProofStore(filename: string, totalLimit: number) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 2000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY,
      venue TEXT NOT NULL,
      started INTEGER NOT NULL,
      state TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS attempts_started ON attempts(started);
    CREATE TABLE IF NOT EXISTS latest (
      venue TEXT PRIMARY KEY,
      proof TEXT NOT NULL,
      signedAt INTEGER NOT NULL
    );
  `);
  const getCached = db.prepare('SELECT proof, signedAt FROM latest WHERE venue = ?');
  const latestAttempt = db.prepare('SELECT started FROM attempts WHERE venue = ? ORDER BY started DESC LIMIT 1');
  const activeAttempt = db.prepare("SELECT started FROM attempts WHERE state = 'running' AND started > ? LIMIT 1");
  const countAfter = db.prepare('SELECT COUNT(*) AS count FROM attempts WHERE started > ?');
  const countAll = db.prepare('SELECT COUNT(*) AS count FROM attempts');
  const addAttempt = db.prepare("INSERT INTO attempts(venue, started, state) VALUES (?, ?, 'running')");
  const updateAttempt = db.prepare("UPDATE attempts SET state = ? WHERE id = ? AND state = 'running'");
  const updateLatest = db.prepare(`
    INSERT INTO latest (venue, proof, signedAt) VALUES (?, ?, ?)
    ON CONFLICT(venue) DO UPDATE SET proof = excluded.proof, signedAt = excluded.signedAt
    WHERE excluded.signedAt > latest.signedAt
  `);

  function atomic<Result>(run: () => Result): Result {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function cached(venue: Venue): CachedRow | undefined {
    return getCached.get(venue) as CachedRow | undefined;
  }

  function reserve(venue: Venue, now: number, recentMs: number, futureToleranceMs: number): Reservation {
    return atomic(() => {
      const saved = cached(venue);
      if (saved && saved.signedAt >= now - recentMs && saved.signedAt <= now + futureToleranceMs) {
        return { type: 'cached', cached: saved };
      }
      const total = countAll.get() as { count: number };
      if (total.count >= totalLimit) return { type: 'limited', reason: 'capture_budget_exhausted', retryAfter: 0 };
      const active = activeAttempt.get(now - LOCK_LEASE_MS) as { started: number } | undefined;
      if (active) return { type: 'limited', reason: 'capture_in_progress', retryAfter: 10 };
      const previous = latestAttempt.get(venue) as { started: number } | undefined;
      if (previous && previous.started + COOLDOWN_MS > now) {
        return { type: 'limited', reason: 'venue_cooldown', retryAfter: Math.ceil((previous.started + COOLDOWN_MS - now) / 1000) };
      }
      const recent = countAfter.get(now - HOUR_MS) as { count: number };
      if (recent.count >= HOURLY_LIMIT) return { type: 'limited', reason: 'hourly_cap', retryAfter: 3600 };
      const result = addAttempt.run(venue, now);
      return { type: 'reserved', id: Number(result.lastInsertRowid) };
    });
  }

  function succeed(id: number, venue: Venue, proof: string, signedAt: number) {
    atomic(() => {
      const result = updateAttempt.run('success', id);
      if (result.changes !== 1) throw new Error('Capture reservation is unavailable.');
      updateLatest.run(venue, proof, signedAt);
    });
  }

  return { cached, reserve, succeed, fail: (id: number) => { updateAttempt.run('failed', id); }, close: () => db.close() };
}

export type ProofStore = ReturnType<typeof createProofStore>;
