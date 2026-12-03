import { utils } from 'ethers';
import { decimalUnits } from './decimal.ts';
import { MARKETS, PAIR, SUPPORTED_DEPTHS, VENUES, marketRules, type BookSide, type Venue } from './markets.ts';

export const TRUSTED_SIGNER = '0x5Ed3176045F68617B0958a61ac1868875C98C14d';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const SIGNER_URL = 'https://primuslabs.xyz';
const EXPECTED_MODE = '{"algorithmType":"mpctls"}';

export type Attestation = {
  recipient: string;
  request: { url: string; header: string; method: string; body: string };
  reponseResolve: { keyName: string; parseType: string; parsePath: string }[];
  data: string;
  attConditions: string;
  timestamp: number;
  additionParams: string;
  attestors: { attestorAddr: string; url: string }[];
  signatures: string[];
};

export type Level = { price: string; quantity: string; levelTimestampSeconds?: number };
export type Snapshot = {
  venue: Venue;
  pair: typeof PAIR;
  source: string;
  signedAttestationTimeMs: number;
  exchangeSnapshotTimeMs: null;
  signer: string;
  updateId?: string;
  bids: Level[];
  asks: Level[];
};

export function exactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function requireProof(value: unknown): asserts value is Attestation {
  if (!exactKeys(value, ['recipient', 'request', 'reponseResolve', 'data', 'attConditions',
    'timestamp', 'additionParams', 'attestors', 'signatures'])) {
    throw new Error('Malformed Primus attestation.');
  }
  const { request, reponseResolve, attestors, signatures } = value;
  if (value.recipient !== ZERO_ADDRESS || value.additionParams !== EXPECTED_MODE ||
      typeof value.timestamp !== 'number' || !Number.isSafeInteger(value.timestamp) || value.timestamp < 1_000_000_000_000 ||
      typeof value.data !== 'string' || value.data.length > 28_000 ||
      typeof value.attConditions !== 'string' || value.attConditions.length > 30_000 ||
      !exactKeys(request, ['url', 'header', 'method', 'body']) ||
      request.method !== 'GET' || request.header !== '' || request.body !== '' ||
      !Array.isArray(reponseResolve) || reponseResolve.length > 120 ||
      !Array.isArray(attestors) || attestors.length !== 1 ||
      !exactKeys(attestors[0], ['attestorAddr', 'url']) || typeof attestors[0].attestorAddr !== 'string' ||
      attestors[0].attestorAddr.toLowerCase() !== TRUSTED_SIGNER.toLowerCase() || attestors[0].url !== SIGNER_URL ||
      !Array.isArray(signatures) || signatures.length !== 1 ||
      typeof signatures[0] !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signatures[0])) {
    throw new Error('Unsupported Primus proof format or attestor.');
  }
}

function verifySigner(proof: Attestation) {
  const { url, header, method, body } = proof.request;
  const request = utils.solidityKeccak256(['string', 'string', 'string', 'string'], [url, header, method, body]);
  const response = proof.reponseResolve.reduce((packed, rule) =>
    utils.solidityPack(['bytes', 'string', 'string', 'string'], [packed, rule.keyName, rule.parseType, rule.parsePath]), '0x');
  const digest = utils.solidityKeccak256(
    ['address', 'bytes32', 'bytes32', 'string', 'string', 'uint64', 'string'],
    [proof.recipient, request, utils.keccak256(response), proof.data, proof.attConditions, proof.timestamp, proof.additionParams],
  );
  try {
    if (utils.recoverAddress(digest, proof.signatures[0]).toLowerCase() === TRUSTED_SIGNER.toLowerCase()) return;
  } catch {
    // Invalid encodings fail the same trust check as a signature from another address.
  }
  throw new Error('Primus signature verification failed.');
}

export function verifyAttestation(value: unknown): { proof: Attestation; snapshot: Snapshot } {
  requireProof(value);
  const venue = VENUES.find((candidate) => MARKETS[candidate].url === value.request.url);
  if (!venue) throw new Error('The signed source or market is unsupported.');
  const depth = SUPPORTED_DEPTHS.find((count) => marketRules(venue, count).length === value.reponseResolve.length);
  if (!depth) throw new Error('Unsupported signed depth.');
  const rules = marketRules(venue, depth);
  const conditions: unknown = JSON.parse(value.attConditions);
  if (!Array.isArray(conditions) || conditions.length !== rules.length) {
    throw new Error('Unexpected signed extraction conditions.');
  }
  rules.forEach((expected, index) => {
    const rule = value.reponseResolve[index];
    const condition: unknown = conditions[index];
    if (!exactKeys(rule, ['keyName', 'parseType', 'parsePath']) || rule.keyName !== expected.keyName ||
        rule.parseType !== '' || rule.parsePath !== expected.parsePath ||
        !exactKeys(condition, ['op', 'field', 'reveal_id']) || condition.op !== 'REVEAL_STRING' ||
        condition.field !== expected.parsePath || condition.reveal_id !== expected.keyName) {
      throw new Error('Signed extraction paths differ from the allowed market schema.');
    }
  });
  verifySigner(value);

  const data: unknown = JSON.parse(value.data);
  if (!exactKeys(data, rules.map(({ keyName }) => keyName))) throw new Error('Signed data does not match the extraction paths.');
  const levels = (side: BookSide): Level[] => {
    const results: Level[] = [];
    let previous: bigint | undefined;
    for (let index = 0; index < depth; index += 1) {
      const prefix = `${side}_${index}`;
      const price = data[`${prefix}_price`];
      const quantity = data[`${prefix}_quantity`];
      if (typeof price !== 'string' || typeof quantity !== 'string') throw new Error('Signed depth values must be decimal strings.');
      const amount = decimalUnits(price, 'Level price');
      if (amount === 0n || decimalUnits(quantity, 'Level quantity') === 0n ||
          (previous !== undefined && (side === 'bids' ? amount >= previous : amount <= previous))) {
        throw new Error('Signed depth is invalid or out of order.');
      }
      const level: Level = { price, quantity };
      if (MARKETS[venue].levelTimestamp) {
        const timestamp = data[`${prefix}_levelTime`];
        if (typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp)) throw new Error('Signed Kraken timestamp is invalid.');
        level.levelTimestampSeconds = Number(timestamp);
      }
      results.push(level);
      previous = amount;
    }
    return results;
  };
  const bids = levels('bids');
  const asks = levels('asks');
  if (decimalUnits(bids[0].price, 'Bid') >= decimalUnits(asks[0].price, 'Ask')) throw new Error('Signed order book is crossed.');
  const snapshot: Snapshot = {
    venue, pair: PAIR, source: value.request.url, signedAttestationTimeMs: value.timestamp,
    exchangeSnapshotTimeMs: null, signer: TRUSTED_SIGNER, bids, asks,
  };
  if (venue === 'binance') {
    if (typeof data.lastUpdateId !== 'string' || !/^\d+$/.test(data.lastUpdateId)) throw new Error('Signed Binance update ID is invalid.');
    snapshot.updateId = data.lastUpdateId;
  }
  return { proof: value, snapshot };
}

export const RECENT_ATTESTATION_MS = 90_000;
export const MAX_CLOCK_SKEW_MS = 5_000;

export function attestationAge(snapshot: Snapshot, now: number) {
  const age = now - snapshot.signedAttestationTimeMs;
  if (age < -MAX_CLOCK_SKEW_MS) return { status: 'future' as const, age };
  if (age > RECENT_ATTESTATION_MS) return { status: 'historical' as const, age };
  return { status: 'recent' as const, age: Math.max(age, 0) };
}
