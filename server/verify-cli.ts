import { readFileSync, statSync } from 'node:fs';
import { verifyAttestation } from '../shared/proof.ts';
import { RECEIPT_LIMIT_BYTES, verifyReceipt } from '../shared/receipt.ts';

try {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: pnpm verify <receipt-or-attestation.json>');
  if (statSync(file).size > RECEIPT_LIMIT_BYTES) throw new Error('The input file is too large.');
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (value && typeof value === 'object' && 'schema' in value) {
    const receipt = verifyReceipt(value);
    console.log(JSON.stringify({ status: 'verified', snapshot: receipt.snapshot, execution: receipt.execution }, null, 2));
  } else {
    const { snapshot } = verifyAttestation(value);
    console.log(JSON.stringify({ status: 'verified', snapshot }, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Verification failed.');
  process.exitCode = 1;
}
