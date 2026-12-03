import { ALGORITHM, normalizeOrder, simulate, type Execution, type OrderInput } from './execution.ts';
import { exactKeys, verifyAttestation, type Attestation, type Snapshot } from './proof.ts';

export const RECEIPT_SCHEMA = 'routewitness-receipt-v1';
export const RECEIPT_LIMIT_BYTES = 128 * 1024;
export type Receipt = {
  schema: typeof RECEIPT_SCHEMA;
  algorithm: typeof ALGORITHM;
  proof: Attestation;
  snapshot: Snapshot;
  order: OrderInput;
  execution: Execution;
  verification: { status: 'verified'; mechanism: 'primus-core-sdk-0.3.9'; signer: string };
};

export function createReceipt(value: unknown, order: unknown): Receipt {
  const verified = verifyAttestation(value);
  const normalizedOrder = normalizeOrder(order);
  return {
    schema: RECEIPT_SCHEMA,
    algorithm: ALGORITHM,
    ...verified,
    order: normalizedOrder,
    execution: simulate(verified.snapshot, normalizedOrder),
    verification: { status: 'verified', mechanism: 'primus-core-sdk-0.3.9', signer: verified.snapshot.signer },
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return '{' + Object.keys(record).sort().map((key) => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function verifyReceipt(value: unknown): Receipt {
  if (!exactKeys(value, ['schema', 'algorithm', 'proof', 'snapshot', 'order', 'execution', 'verification']) ||
      value.schema !== RECEIPT_SCHEMA || value.algorithm !== ALGORITHM) {
    throw new Error('This file is not a supported RouteWitness receipt.');
  }
  const verified = createReceipt(value.proof, value.order);
  for (const field of ['snapshot', 'execution', 'order', 'verification'] as const) {
    if (canonical(value[field]) !== canonical(verified[field])) {
      throw new Error(`Receipt ${field} differs from independent replay.`);
    }
  }
  return verified;
}
