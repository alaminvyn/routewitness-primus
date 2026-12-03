import { SCALE, decimalUnits, fixed, roundedDivide } from './decimal.ts';
import { isVenue, type Venue } from './markets.ts';
import { attestationAge, exactKeys, type Level, type Snapshot } from './proof.ts';

export const ALGORITHM = 'routewitness-depth-v1';
const BPS_PRECISION = 10_000n;
export type Direction = 'buy' | 'sell';
export type OrderInput = { side: Direction; quantityBtc: string; feeBps: string };

export function marketReference(snapshot: Snapshot) {
  const bid = decimalUnits(snapshot.bids[0].price, 'Best bid');
  const ask = decimalUnits(snapshot.asks[0].price, 'Best ask');
  const midDouble = bid + ask;
  const spread = ask - bid;
  return {
    midDouble,
    bestBidUsdt: fixed(bid),
    bestAskUsdt: fixed(ask),
    midpointUsdt: fixed(midDouble * 5n, 9),
    spreadUsdt: fixed(spread),
    spreadBps: fixed(roundedDivide(2n * spread * 10_000n * BPS_PRECISION, midDouble), 4),
  };
}

export function normalizeOrder(value: unknown): OrderInput {
  if (!exactKeys(value, ['side', 'quantityBtc', 'feeBps']) || (value.side !== 'buy' && value.side !== 'sell')) {
    throw new Error('Choose a hypothetical buy or sell order.');
  }
  const amount = decimalUnits(value.quantityBtc, 'Order amount');
  const fee = decimalUnits(value.feeBps, 'Fee');
  if (amount <= 0n || amount > 1_000_000n * SCALE) throw new Error('Enter an amount above 0 and at most 1,000,000 BTC.');
  if (fee > 10_000n * SCALE) throw new Error('Enter a fee between 0 and 10,000 bps.');
  return { side: value.side, quantityBtc: fixed(amount), feeBps: fixed(fee) };
}

type Fill = { priceUsdt: string; quantityBtc: string; notionalUsdt: string };
function walk(levels: Level[], requested: bigint) {
  let remaining = requested;
  let available = 0n;
  let notional = 0n;
  const fills: Fill[] = [];
  for (const level of levels) {
    const quantity = decimalUnits(level.quantity, 'Level quantity');
    available += quantity;
    if (remaining === 0n) continue;
    const fill = remaining < quantity ? remaining : quantity;
    const price = decimalUnits(level.price, 'Level price');
    const value = fill * price;
    notional += value;
    remaining -= fill;
    fills.push({ priceUsdt: fixed(price), quantityBtc: fixed(fill), notionalUsdt: fixed(value, 16) });
  }
  return { remaining, available, notional, fills };
}

export function simulate(snapshot: Snapshot, value: unknown) {
  const order = normalizeOrder(value);
  const quantity = decimalUnits(order.quantityBtc, 'Order amount');
  const fee = decimalUnits(order.feeBps, 'Fee');
  const { midDouble, ...reference } = marketReference(snapshot);
  const { remaining, available, notional, fills } = walk(order.side === 'buy' ? snapshot.asks : snapshot.bids, quantity);
  const filled = quantity - remaining;
  const fees = roundedDivide(notional * fee, SCALE * 10_000n);
  const total = order.side === 'buy' ? notional + fees : notional - fees;
  const slipNumerator = (2n * notional - midDouble * filled) * (order.side === 'buy' ? 1n : -1n);
  return {
    fillStatus: remaining === 0n ? 'full' as const : 'partial' as const,
    requestedBtc: fixed(quantity),
    filledBtc: fixed(filled),
    unfilledBtc: fixed(remaining),
    authenticatedLiquidityBtc: fixed(available),
    ...reference,
    averageExecutionUsdt: filled > 0n ? fixed(roundedDivide(notional, filled)) : null,
    slippageBps: filled > 0n ? fixed(roundedDivide(slipNumerator * 10_000n * BPS_PRECISION, midDouble * filled), 4) : null,
    grossNotionalUsdt: fixed(notional, 16),
    estimatedFeesUsdt: fixed(fees, 16),
    netQuoteUsdt: fixed(total, 16),
    quoteFlow: order.side === 'buy' ? 'cost' as const : 'proceeds' as const,
    fills,
  };
}

export type Execution = ReturnType<typeof simulate>;
export const ATTESTATION_ALIGNMENT_MS = 30_000;

export function compareSnapshots(first: Snapshot, second: Snapshot, value: unknown, now: number) {
  if (first.venue === second.venue || !isVenue(first.venue) || !isVenue(second.venue) || first.pair !== second.pair) {
    throw new Error('Comparison requires two different venues on an equivalent market.');
  }
  const order = normalizeOrder(value);
  const age = [attestationAge(first, now).status, attestationAge(second, now).status];
  const gapMs = Math.abs(first.signedAttestationTimeMs - second.signedAttestationTimeMs);
  const recent = age.every((status) => status === 'recent');
  const entries = [first, second].map((snapshot) => ({
    venue: snapshot.venue satisfies Venue,
    result: simulate(snapshot, order),
  }));
  return {
    entries,
    gapMs,
    timing: !recent ? 'historical' as const : gapMs > ATTESTATION_ALIGNMENT_MS ? 'separated' as const : 'attested-within-window' as const,
    exchangeAlignment: 'unavailable' as const,
  };
}
