import { execFile } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { isVenue, type Venue } from '../shared/markets.ts';
import { MAX_CLOCK_SKEW_MS, RECENT_ATTESTATION_MS, verifyAttestation, type Attestation } from '../shared/proof.ts';
import { createProofStore, type ProofStore } from './store.ts';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const initialProofs: Record<Venue, string> = {
  binance: 'binance-20-level-attestation.json',
  kraken: 'kraken-3-level-attestation.json',
};
const archive = Object.fromEntries(Object.entries(initialProofs).map(([venue, file]) => {
  const { proof, snapshot } = verifyAttestation(JSON.parse(readFileSync(join(root, 'evidence', file), 'utf8')));
  if (snapshot.venue !== venue) throw new Error('Archive proof source mismatch.');
  return [venue, proof];
})) as Record<Venue, Attestation>;

const supportedFiles: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2',
};

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

async function performCapture(venue: Venue) {
  const { stdout } = await exec(process.execPath, [join(root, 'server/capture-worker.ts'), venue], {
    timeout: 105_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
  });
  const line = stdout.split('\n').find((entry) => entry.startsWith('routewitness-proof '));
  if (!line) throw new Error('Capture worker output was unavailable.');
  return JSON.parse(line.slice('routewitness-proof '.length)) as unknown;
}

type BackendStore = { [Key in 'cached' | 'reserve' | 'succeed' | 'fail']:
  (...args: Parameters<ProofStore[Key]>) => ReturnType<ProofStore[Key]> | Promise<ReturnType<ProofStore[Key]>> };

type ServerOptions = {
  store: BackendStore;
  captureToken?: string;
  capture?: (venue: Venue) => Promise<unknown>;
  now?: () => number;
};

export function createRequestHandler(options: ServerOptions) {
  const operator = options.captureToken && options.captureToken.length >= 32 ? digest(options.captureToken) : undefined;
  const capture = options.capture ?? performCapture;
  const now = options.now ?? Date.now;
  function hasAccess(req: IncomingMessage) {
    const value = req.headers.authorization;
    return operator && typeof value === 'string' && value.length <= 256 && value.startsWith('Bearer ') &&
      timingSafeEqual(operator, digest(value.slice(7)));
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    const pathname = req.url?.split('?')[0] ?? '';
    if (pathname === '/api/status' && req.method === 'GET') {
      return json(res, 200, { status: 'ready', liveCaptureEnabled: !!operator });
    }
    const bookRoute = /^\/api\/books\/([a-z]+)(\/capture)?$/.exec(pathname);
    if (bookRoute && isVenue(bookRoute[1])) {
      const [, venue, action] = bookRoute as unknown as [string, Venue, string | undefined];
      if (!action && req.method === 'GET') {
        const cached = await Promise.resolve().then(() => options.store.cached(venue)).catch(() => undefined);
        return json(res, 200, cached ? { proof: JSON.parse(cached.proof), origin: 'cache' }
          : { proof: archive[venue], origin: 'archive' });
      }
      if (action && req.method === 'POST') {
        if (!operator) return json(res, 503, { code: 'capture_disabled' });
        if (!hasAccess(req)) return json(res, 401, { code: 'operator_authorization_required' });
        const result = await options.store.reserve(venue, now(), RECENT_ATTESTATION_MS, MAX_CLOCK_SKEW_MS);
        if (result.type === 'cached') return json(res, 200, { proof: JSON.parse(result.cached.proof), origin: 'cache' });
        if (result.type === 'limited') {
          if (result.retryAfter) res.setHeader('Retry-After', result.retryAfter);
          return json(res, 429, { code: result.reason });
        }
        try {
          const verified = verifyAttestation(await capture(venue));
          const signedAt = verified.snapshot.signedAttestationTimeMs;
          const current = now();
          if (verified.snapshot.venue !== venue || signedAt > current + MAX_CLOCK_SKEW_MS ||
              signedAt < current - RECENT_ATTESTATION_MS) throw new Error('Captured proof failed the time or venue policy.');
          await options.store.succeed(result.id, venue, JSON.stringify(verified.proof), signedAt);
          return json(res, 200, { proof: verified.proof, origin: 'live' });
        } catch {
          await options.store.fail(result.id);
          return json(res, 502, { code: 'capture_failed' });
        }
      }
      return json(res, 405, { code: 'method_not_allowed' });
    }
    if (pathname.startsWith('/api/')) return json(res, 404, { code: 'unknown_route' });

    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { code: 'method_not_allowed' });
    const target = pathname === '/' ? 'index.html'
      : /^\/(?:assets\/[a-zA-Z0-9_.-]+|favicon\.svg|routewitness-logo\.(?:svg|png))$/.test(pathname) ? pathname.slice(1) : '';
    const mime = supportedFiles[extname(target)];
    if (!mime) return json(res, 404, { code: 'not_found' });
    const file = await readFile(join(root, 'dist', target)).catch(() => null);
    if (!file) return json(res, 404, { code: 'frontend_build_missing' });
    res.writeHead(200, {
      'Content-Type': mime, 'Content-Length': file.length,
      'Cache-Control': target.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : file);
  }

  return (req: IncomingMessage, res: ServerResponse) => {
    return handle(req, res).catch(() => {
      if (!res.headersSent) json(res, 500, { code: 'server_error' });
      else res.end();
    });
  };
}

export function buildServer(options: ServerOptions) {
  return createServer(createRequestHandler(options));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, ROUTEWITNESS_CAPTURE_TOKEN } = process.env;
  const limit = Number(process.env.ROUTEWITNESS_CAPTURE_BUDGET ?? '12');
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 24) throw new Error('Capture budget must be between 0 and 24.');
  mkdirSync(join(root, '.local'), { recursive: true, mode: 0o700 });
  const store = createProofStore(process.env.ROUTEWITNESS_DB ?? join(root, '.local', 'proofs.sqlite'), limit);
  const captureToken = PRIMUS_APP_ID && PRIMUS_APP_SECRET ? ROUTEWITNESS_CAPTURE_TOKEN : undefined;
  const server = buildServer({ store, captureToken });
  server.listen(Number(process.env.PORT ?? '8787'), process.env.HOST ?? '127.0.0.1', () => {
    console.log('RouteWitness backend ready.');
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { server.close(() => { store.close(); }); });
  }
}
