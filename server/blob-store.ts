import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import type { Venue } from '../shared/markets.ts';
import { COOLDOWN_MS, HOUR_MS, HOURLY_LIMIT, LOCK_LEASE_MS, type CachedRow, type Reservation } from './store.ts';

const PATH = 'routewitness/capture-ledger-v1.json';
const OPTIONS = { access: 'private' as const };
type Attempt = { id: number; venue: Venue; started: number; state: 'running' | 'success' | 'failed' };
type State = { attempts: Attempt[]; latest: Partial<Record<Venue, CachedRow>> };
const freshState = (): State => ({ attempts: [], latest: {} });

export function createBlobStore(totalLimit: number) {
  async function read() {
    const result = await get(PATH, { access: OPTIONS.access, useCache: false, abortSignal: AbortSignal.timeout(5_000) });
    if (!result) return { state: freshState(), etag: undefined };
    if (!result.stream || !result.blob.etag) throw new Error('Proof capture ledger is unavailable.');
    const state = await new Response(result.stream).json() as State;
    if (!Array.isArray(state.attempts) || state.attempts.length > 24 || !state.latest || typeof state.latest !== 'object') {
      throw new Error('Invalid proof capture ledger.');
    }
    // Origin GET presents the stored version as a weak HTTP validator. Blob's
    // compare-and-swap endpoint requires the strong version returned by HEAD.
    const etag = result.blob.etag.replace(/^W\//, '');
    return { state, etag };
  }

  async function update<Result>(operation: (state: State) => { value: Result; changed?: true }): Promise<Result> {
    for (let retry = 0; retry < 3; retry += 1) {
      const { state, etag } = await read();
      const result = operation(state);
      if (!result.changed) return result.value;
      try {
        await put(PATH, JSON.stringify(state), {
          access: OPTIONS.access,
          contentType: 'application/json',
          addRandomSuffix: false,
          allowOverwrite: !!etag,
          ifMatch: etag,
          abortSignal: AbortSignal.timeout(5_000),
        });
        return result.value;
      } catch (error) {
        // A concurrent initializer can return a generic path-conflict error.
        if (etag && !(error instanceof BlobPreconditionFailedError)) throw error;
      }
    }
    throw new Error('Could not reserve the proof capture ledger.');
  }

  async function reserve(venue: Venue, now: number, recentMs: number, futureTolerance: number) {
    return update<Reservation>((state) => {
      const saved = state.latest[venue];
      if (saved && saved.signedAt >= now - recentMs && saved.signedAt <= now + futureTolerance) {
        return { value: { type: 'cached', cached: saved } };
      }
      if (state.attempts.length >= totalLimit) return { value: { type: 'limited', reason: 'capture_budget_exhausted', retryAfter: 0 } };
      if (state.attempts.some((attempt) => attempt.state === 'running' && attempt.started > now - LOCK_LEASE_MS)) {
        return { value: { type: 'limited', reason: 'capture_in_progress', retryAfter: 10 } };
      }
      const previous = state.attempts.findLast((attempt) => attempt.venue === venue);
      if (previous && previous.started > now - COOLDOWN_MS) {
        return { value: { type: 'limited', reason: 'venue_cooldown', retryAfter: Math.ceil((previous.started + COOLDOWN_MS - now) / 1000) } };
      }
      if (state.attempts.filter((attempt) => attempt.started > now - HOUR_MS).length >= HOURLY_LIMIT) {
        return { value: { type: 'limited', reason: 'hourly_cap', retryAfter: 3600 } };
      }
      const id = state.attempts.length + 1;
      state.attempts.push({ id, venue, started: now, state: 'running' });
      return { value: { type: 'reserved', id }, changed: true };
    });
  }

  async function record(id: number, result?: { venue: Venue; proof: string; signedAt: number }) {
    await update((state) => {
      const attempt = state.attempts.find((candidate) => candidate.id === id);
      if (!attempt || attempt.state !== 'running') throw new Error('Capture reservation is unavailable.');
      attempt.state = result ? 'success' : 'failed';
      if (result && attempt.venue === result.venue) {
        const previous = state.latest[result.venue];
        if (!previous || previous.signedAt < result.signedAt) {
          state.latest[result.venue] = { proof: result.proof, signedAt: result.signedAt };
        }
      }
      return { value: undefined, changed: true as const };
    });
  }

  return {
    cached: async (venue: Venue) => (await read()).state.latest[venue],
    reserve,
    succeed: (id: number, venue: Venue, proof: string, signedAt: number) => record(id, { venue, proof, signedAt }),
    fail: (id: number) => record(id),
  };
}
