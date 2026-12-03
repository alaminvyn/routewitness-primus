export const DECIMALS = 8;
export const SCALE = 100_000_000n;

export function decimalUnits(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,8})?$/.test(value)) {
    throw new Error(`${label} requires a nonnegative decimal with up to eight places.`);
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(DECIMALS, '0'));
}

export function fixed(value: bigint, places = DECIMALS): string {
  const sign = value < 0n ? '-' : '';
  const text = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
  return `${sign}${text.slice(0, -places)}.${text.slice(-places)}`;
}

export function roundedDivide(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Division requires a positive denominator.');
  if (numerator < 0n) return -roundedDivide(-numerator, denominator);
  return (numerator + denominator / 2n) / denominator;
}
