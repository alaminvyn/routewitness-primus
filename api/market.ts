import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequestHandler } from '../server/index.ts';
import { createBlobStore } from '../server/blob-store.ts';

const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, ROUTEWITNESS_CAPTURE_TOKEN, BLOB_READ_WRITE_TOKEN } = process.env;
const budget = Number(process.env.ROUTEWITNESS_CAPTURE_BUDGET ?? '12');
if (!Number.isSafeInteger(budget) || budget < 0 || budget > 24) throw new Error('Invalid proof capture budget.');
const credentialsReady = PRIMUS_APP_ID && PRIMUS_APP_SECRET && BLOB_READ_WRITE_TOKEN;
const store = createBlobStore(budget);
const handler = createRequestHandler({ store, captureToken: credentialsReady ? ROUTEWITNESS_CAPTURE_TOKEN : undefined });

export default function market(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/api/market', 'https://routewitness.vercel.app');
  const route = url.searchParams.get('route');
  if (route === 'status') req.url = '/api/status';
  else if (route === 'binance' || route === 'kraken' || route === 'binance/capture' || route === 'kraken/capture') {
    req.url = '/api/books/' + route;
  }
  return handler(req, res);
}
