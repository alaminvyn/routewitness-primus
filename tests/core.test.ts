import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { Wallet, utils } from 'ethers';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { attestationAge, verifyAttestation, type Attestation, type Snapshot } from '../shared/proof.ts';
import { compareSnapshots, normalizeOrder, simulate } from '../shared/execution.ts';
import { createReceipt, verifyReceipt } from '../shared/receipt.ts';
import { createProofStore } from '../server/store.ts';
import { buildServer } from '../server/index.ts';

const proof = (name: string): Attestation => JSON.parse(readFileSync(new URL(`../evidence/${name}.json`, import.meta.url), 'utf8'));
const binance = proof('binance-20-level-attestation');
const kraken = proof('kraken-3-level-attestation');
const hosted = proof('binance-3-level-attestation-hosted');
const order = { side: 'buy', quantityBtc: '0.5', feeBps: '10' };
const require = createRequire(import.meta.url);

test('each genuine archive and hosted capture agrees with the official SDK verifier', () => {
  const { PrimusCoreTLS } = require('@primuslabs/zktls-core-sdk');
  const sdk = new PrimusCoreTLS();
  for (const capture of [binance, kraken, hosted]) {
    const { snapshot } = verifyAttestation(capture);
    assert(sdk.verifyAttestation(capture));
    assert.equal(snapshot.exchangeSnapshotTimeMs, null);
    assert.equal(snapshot.signedAttestationTimeMs, capture.timestamp);
  }
  assert.equal(verifyAttestation(binance).snapshot.bids.length, 20);
  assert.equal(verifyAttestation(kraken).snapshot.asks[0].levelTimestampSeconds, 1796271814);
});

test('proof changes and a mathematically valid untrusted signer are rejected', () => {
  for (const mutate of [
    (copy: Attestation) => { copy.timestamp += 1; },
    (copy: Attestation) => { copy.request.url = copy.request.url.replace('BTCUSDT', 'ETHUSDT'); },
    (copy: Attestation) => { copy.request.url = copy.request.url.replace('data-api.binance.vision', 'example.com'); },
    (copy: Attestation) => { copy.data = JSON.stringify({ ...JSON.parse(copy.data), bids_0_price: '1.0' }); },
    (copy: Attestation) => { copy.data = JSON.stringify({ ...JSON.parse(copy.data), asks_0_quantity: '1.0' }); },
    (copy: Attestation) => { copy.data = '{}'; },
    (copy: Attestation) => { copy.reponseResolve[0].parsePath = '$.different'; },
  ]) {
    const changed = structuredClone(binance);
    mutate(changed);
    assert.throws(() => verifyAttestation(changed));
  }
  const { encodeAttestation } = require(join(dirname(require.resolve('@primuslabs/zktls-core-sdk')), 'utils'));
  const altered = structuredClone(binance);
  const outsider = Wallet.createRandom();
  const digest = encodeAttestation(altered);
  altered.signatures[0] = utils.joinSignature(outsider._signingKey().signDigest(digest));
  assert.equal(utils.recoverAddress(digest, altered.signatures[0]), outsider.address);
  assert.throws(() => verifyAttestation(altered), /signature/i);
  altered.attestors[0].attestorAddr = outsider.address;
  assert.throws(() => verifyAttestation(altered), /attestor/i);
});

test('fixed-point buy, sell, fee, partial fill and precision', () => {
  const snapshot: Snapshot = {
    ...verifyAttestation(binance).snapshot,
    bids: [{ price: '100.00', quantity: '1' }, { price: '99.00', quantity: '0.5' }],
    asks: [{ price: '101.00', quantity: '1' }, { price: '102.00', quantity: '1' }],
  };
  const buy = simulate(snapshot, { side: 'buy', quantityBtc: '1.5', feeBps: '10' });
  assert.equal(buy.midpointUsdt, '100.500000000');
  assert.equal(buy.averageExecutionUsdt, '101.33333333');
  assert.equal(buy.grossNotionalUsdt, '152.0000000000000000');
  assert.equal(buy.netQuoteUsdt, '152.1520000000000000');
  assert.equal(buy.slippageBps, '82.9187');
  const sell = simulate(snapshot, { side: 'sell', quantityBtc: '2', feeBps: '10' });
  assert.equal(sell.fillStatus, 'partial');
  assert.equal(sell.unfilledBtc, '0.50000000');
  assert.equal(sell.averageExecutionUsdt, '99.66666667');
  assert.equal(sell.netQuoteUsdt, '149.3505000000000000');
  assert.equal(sell.slippageBps, '82.9187');
  assert.throws(() => normalizeOrder({ ...order, quantityBtc: '0.000000001' }));
  assert.throws(() => normalizeOrder({ ...order, feeBps: '10000.01' }));
});

test('receipt round trip and detection of changed data, fee, and calculated totals', () => {
  const original = createReceipt(binance, order);
  assert.deepEqual(verifyReceipt(JSON.parse(JSON.stringify(original))), original);
  for (const field of ['proof', 'snapshot', 'order', 'execution'] as const) {
    const changed = structuredClone(original);
    if (field === 'proof') changed.proof.data = JSON.stringify({ ...JSON.parse(changed.proof.data), asks_0_price: '1' });
    if (field === 'snapshot') changed.snapshot.bids[0].quantity = '0.1';
    if (field === 'order') changed.order.feeBps = '20';
    if (field === 'execution') changed.execution.netQuoteUsdt = '0';
    assert.throws(() => verifyReceipt(changed));
  }
});

test('compare identical hypothetical inputs and distinguish attestation time from exchange time', () => {
  const first = verifyAttestation(binance).snapshot;
  const second = verifyAttestation(kraken).snapshot;
  const now = Math.max(first.signedAttestationTimeMs, second.signedAttestationTimeMs);
  const result = compareSnapshots(first, second, order, now);
  assert.equal(result.exchangeAlignment, 'unavailable');
  assert.equal(result.entries[0].result.requestedBtc, result.entries[1].result.requestedBtc);
  assert.equal(result.timing, 'historical');
  assert.equal(attestationAge(first, now + 91_000).status, 'historical');
  assert.throws(() => compareSnapshots(first, { ...second, pair: 'BTC/USD' as Snapshot['pair'] }, order, now));
});

test('persistent store shares reservations and preserves proof budget across connections', () => {
  const directory = mkdtempSync(join(tmpdir(), 'routewitness-test-'));
  const file = join(directory, 'db.sqlite');
  const first = createProofStore(file, 2);
  const second = createProofStore(file, 2);
  try {
    const time = binance.timestamp;
    const initial = first.reserve('binance', time, 90_000, 5000);
    assert.equal(initial.type, 'reserved');
    if (initial.type !== 'reserved') throw new Error('Reservation failed.');
    assert.deepEqual(second.reserve('kraken', time, 90_000, 5000),
      { type: 'limited', reason: 'capture_in_progress', retryAfter: 10 });
    first.succeed(initial.id, 'binance', JSON.stringify(binance), time);
    assert.equal(second.reserve('binance', time, 90_000, 5000).type, 'cached');
    const attempt = second.reserve('kraken', time + 10_000, 90_000, 5000);
    assert.equal(attempt.type, 'reserved');
    if (attempt.type !== 'reserved') throw new Error('Reservation failed.');
    second.fail(attempt.id);
    assert.deepEqual(first.reserve('binance', time + 150_000, 90_000, 5000),
      { type: 'limited', reason: 'capture_budget_exhausted', retryAfter: 0 });
  } finally {
    first.close();
    second.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('HTTP workflow with a mocked provider delivering genuine proof bytes', async () => {
  const store = createProofStore(':memory:', 2);
  let calls = 0;
  let release: (() => void) | undefined;
  let time = hosted.timestamp;
  const token = 'test-operator-authorization-32-plus-characters';
  const server = buildServer({
    store, captureToken: token, now: () => time,
    capture: async () => {
      calls += 1;
      if (calls > 1) throw new Error('Simulated upstream outage');
      await new Promise<void>((done) => { release = done; });
      return hosted;
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api/books`;
  const post = (venue: string) => fetch(`${url}/${venue}/capture`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  try {
    assert.equal((await (await fetch(`${url}/binance`)).json()).origin, 'archive');
    assert.equal((await fetch(`${url}/unsupported`)).status, 404);
    assert.equal((await fetch(`${url}/binance/capture`, { method: 'POST' })).status, 401);
    const underway = post('binance');
    for (let i = 0; i < 20 && !release; i += 1) await new Promise((done) => setTimeout(done, 5));
    assert(release);
    assert.equal((await post('kraken')).status, 429);
    release();
    const captured = await underway;
    assert.equal(captured.status, 200);
    assert.equal((await captured.json()).origin, 'live');
    assert.equal((await (await post('binance')).json()).origin, 'cache');
    assert.equal(calls, 1);
    time += 100_000;
    assert.equal((await post('binance')).status, 502);
    assert.equal((await (await fetch(`${url}/binance`)).json()).origin, 'cache');
    assert.equal(calls, 2);
  } finally {
    release?.();
    server.closeAllConnections();
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    store.close();
  }
});
