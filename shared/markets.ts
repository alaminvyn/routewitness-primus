export const MARKETS = {
  binance: {
    name: 'Binance',
    symbol: 'BTCUSDT',
    url: 'https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=20',
    root: '$',
    levelTimestamp: false,
    captureLevels: 20,
  },
  kraken: {
    name: 'Kraken',
    symbol: 'XBTUSDT',
    url: 'https://api.kraken.com/0/public/Depth?pair=XBTUSDT&count=20',
    root: '$.result.XBTUSDT',
    levelTimestamp: true,
    captureLevels: 3,
  },
} as const;

export type Venue = keyof typeof MARKETS;
export type BookSide = 'bids' | 'asks';
export const VENUES = Object.keys(MARKETS) as Venue[];
export const SUPPORTED_DEPTHS = [2, 3, 5, 20] as const;
export const PAIR = 'BTC/USDT' as const;

export function isVenue(value: unknown): value is Venue {
  return typeof value === 'string' && Object.hasOwn(MARKETS, value);
}

export function marketRules(venue: Venue, depth: number) {
  const market = MARKETS[venue];
  const rules = venue === 'binance' ? [{ keyName: 'lastUpdateId', parseType: 'json', parsePath: '$.lastUpdateId' }] : [];
  for (const side of ['bids', 'asks']) {
    for (let index = 0; index < depth; index += 1) {
      const fields = market.levelTimestamp ? ['price', 'quantity', 'levelTime'] : ['price', 'quantity'];
      fields.forEach((field, column) => rules.push({
        keyName: `${side}_${index}_${field}`,
        parseType: 'json',
        parsePath: `${market.root}.${side}[${index}][${column}]`,
      }));
    }
  }
  return rules;
}
