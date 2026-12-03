import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { compareSnapshots, marketReference, simulate } from '../shared/execution.ts';
import type { Direction, Execution, OrderInput } from '../shared/execution.ts';
import { MARKETS, VENUES, type Venue } from '../shared/markets.ts';
import { attestationAge, verifyAttestation, type Attestation, type Snapshot } from '../shared/proof.ts';
import { createReceipt, RECEIPT_LIMIT_BYTES, verifyReceipt } from '../shared/receipt.ts';
import type { Receipt } from '../shared/receipt.ts';
import { DepthPanel } from './Depth.tsx';
import { numberText, saveJson, utcTime } from './display.ts';

type IconName = 'check' | 'download' | 'upload' | 'arrow' | 'refresh' | 'shield';
const iconPaths: Record<IconName, ReactNode> = {
  check: <path d="m4 8 3 3 6-6" />,
  download: <><path d="M8 2v8m-3-3 3 3 3-3" /><path d="M3 11v3h10v-3" /></>,
  upload: <><path d="M8 11V3m-3 3 3-3 3 3" /><path d="M3 11v3h10v-3" /></>,
  arrow: <path d="M3 8h10m-4-4 4 4-4 4" />,
  refresh: <><path d="M13 6A5.3 5.3 0 1 0 13 10" /><path d="M13 2v4H9" /></>,
  shield: <><path d="M8 2 3 4v4c0 3 2.4 5 5 6 2.6-1 5-3 5-6V4L8 2Z" /><path d="m6 8 1.3 1.2L10 6.5" /></>,
};

function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name]}</svg>;
}

type Book = { proof: Attestation; snapshot: Snapshot; origin: 'archive' | 'cache' | 'live' };
const captureErrors: Record<string, string> = {
  capture_disabled: 'Live capture is unavailable.',
  operator_authorization_required: 'Enter a valid capture token.',
  capture_budget_exhausted: 'The live capture limit has been reached. Saved evidence is still available.',
  capture_in_progress: 'A market capture is already in progress.',
  venue_cooldown: 'A capture was recently requested for this venue. Try again shortly.',
  hourly_cap: 'The hourly capture limit has been reached.',
  capture_failed: 'Primus could not return a valid proof. The previous evidence is still available.',
};
const loadFailure = 'The signed order book could not be loaded.';

async function getBook(venue: Venue, token?: string): Promise<Book> {
  const path = `/api/books/${venue}${token === undefined ? '' : '/capture'}`;
  const response = await fetch(path, token === undefined ? undefined : { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok && token === undefined) throw new Error(loadFailure);
  const payload = await response.json();
  if (!response.ok) throw new Error(captureErrors[payload.code] ?? 'The capture service is unavailable.');
  const verified = verifyAttestation(payload.proof);
  if (verified.snapshot.venue !== venue || !['archive', 'live', 'cache'].includes(payload.origin)) throw new Error(loadFailure);
  return { ...verified, origin: payload.origin };
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return <div className="market-stat"><span>{label}</span><strong>{children}</strong></div>;
}

function Result({ result, order }: { result: Execution; order: OrderInput }) {
  const partial = result.fillStatus === 'partial';
  return <>
    <div className="result-lead">
      <div><span>Average execution</span>
        <strong title={result.averageExecutionUsdt ?? undefined}>{numberText(result.averageExecutionUsdt, 3, 2)} <small>USDT</small></strong>
      </div>
      <div className="result-slippage">
        <span>Midpoint slippage</span><strong>{numberText(result.slippageBps, 4)} <small>bps</small></strong>
      </div>
    </div>
    <div className={partial ? 'fill-state partial' : 'fill-state'}>
      <Icon name={partial ? 'arrow' : 'check'} />
      <span><strong>{partial ? 'Partial fill' : 'Full fill'}</strong> · {numberText(result.filledBtc, 8)} of {numberText(result.requestedBtc, 8)} BTC</span>
    </div>
    <dl className="cost-rows">
      <div><dt>Authenticated liquidity</dt><dd>{numberText(result.authenticatedLiquidityBtc, 8)} BTC</dd></div>
      <div><dt>Gross notional</dt><dd title={result.grossNotionalUsdt}>{numberText(result.grossNotionalUsdt, 2, 2)} USDT</dd></div>
      <div><dt>Estimated fee <small>({numberText(order.feeBps, 8)} bps)</small></dt><dd title={result.estimatedFeesUsdt}>{numberText(result.estimatedFeesUsdt, 2, 2)} USDT</dd></div>
      <div className="net-cost"><dt>{result.quoteFlow === 'cost' ? 'Total estimated cost' : 'Net estimated proceeds'}</dt>
        <dd title={result.netQuoteUsdt}>{numberText(result.netQuoteUsdt, 2, 2)} USDT</dd></div>
    </dl>
  </>;
}

function Comparisons({ books, order, now }: { books: Partial<Record<Venue, Book>>; order: OrderInput; now: number }) {
  const comparison = useMemo(() => {
    if (!books.binance || !books.kraken) return null;
    try { return compareSnapshots(books.binance.snapshot, books.kraken.snapshot, order, now); } catch { return null; }
  }, [books, order, now]);
  return <section id="compare" className="page-section" aria-labelledby="compare-title">
    <div className="section-head"><div><h2 id="compare-title">Venue comparison</h2>
      <p>Replay the same hypothetical order against each venue’s authenticated depth.</p></div>
      <span className="market-tag">BTC / USDT</span>
    </div>
    {comparison ? <div className="panel comparison-panel">
      <div className="table-scroll"><table className="comparison-table">
        <thead><tr><th>Venue</th><th>Signed depth</th><th>Average price</th><th>Filled BTC</th><th>Attested at</th></tr></thead>
        <tbody>{comparison.entries.map(({ venue, result }) => <tr key={venue}>
          <th scope="row">{MARKETS[venue].name}</th>
          <td>{books[venue]!.snapshot.bids.length} per side</td>
          <td>{numberText(result.averageExecutionUsdt, 3, 2)} <small>USDT</small></td>
          <td>{numberText(result.filledBtc, 8)} <small className={result.fillStatus === 'partial' ? 'warning-text' : ''}>{result.fillStatus}</small></td>
          <td>{utcTime(books[venue]!.snapshot.signedAttestationTimeMs)}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="comparison-note">
        <Icon name="shield" /><span>{comparison.timing === 'historical' ? 'Historical signed evidence. ' : ''}
          Attestations are {numberText(comparison.gapMs / 1000, 1)} seconds apart. Exchange snapshot alignment is unavailable, so the venues are shown without a ranking.</span>
      </div>
    </div> : <div className="panel empty">Two verified venues and a valid order are needed to replay this comparison.</div>}
  </section>;
}

function ReceiptVerifier() {
  const [review, setReview] = useState<{ receipt?: Receipt; error?: string; filename?: string }>({});
  async function checkFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > RECEIPT_LIMIT_BYTES) throw new Error('Receipt exceeds the 128 KB size limit.');
      const receipt = verifyReceipt(JSON.parse(await file.text()));
      setReview({ filename: file.name, receipt });
    } catch (error) {
      setReview({ filename: file.name, error: error instanceof SyntaxError ? 'Receipt is not valid JSON.'
        : error instanceof Error ? error.message : 'Receipt could not be verified.' });
    }
  }
  return <div className="panel receipt-panel">
    <div className="panel-head"><div><h3>Verify a receipt</h3><p>Check the Primus signature and replay the calculation locally.</p></div><Icon name="shield" /></div>
    <label className="file-box">
      <Icon name="upload" /><span>Choose receipt</span><small>RouteWitness JSON · up to 128 KB</small>
      <input type="file" accept=".json,application/json" onChange={checkFile} />
    </label>
    <div aria-live="polite">
      {review.receipt && <div className="verify-result success" role="status"><Icon name="check" /><div>
        <strong>Signature verified · Replay matched</strong><p>{MARKETS[review.receipt.snapshot.venue].name} · {numberText(review.receipt.execution.filledBtc, 8)} BTC filled</p>
        <p>Attested {utcTime(review.receipt.snapshot.signedAttestationTimeMs)}</p></div></div>}
      {review.error && <div className="verify-result rejected" role="alert"><div><strong>Receipt rejected</strong><p>{review.error}</p></div></div>}
    </div>
  </div>;
}

function SourceEvidence({ book }: { book: Book | undefined }) {
  return <div className="panel receipt-panel evidence-panel">
    <div className="panel-head"><div><h3>Source evidence</h3><p>Original attestation for the selected venue.</p></div><Icon name="shield" /></div>
    {book ? <>
      <dl className="evidence-fields">
        <div><dt>Source</dt><dd><a href={book.snapshot.source} target="_blank" rel="noreferrer">{new URL(book.snapshot.source).hostname}<span aria-hidden="true"> ↗</span></a></dd></div>
        <div><dt>Attestation time</dt><dd>{utcTime(book.snapshot.signedAttestationTimeMs)}</dd></div>
        <div><dt>Exchange snapshot time</dt><dd>Unavailable</dd></div>
        {book.snapshot.updateId && <div><dt>Exchange update ID</dt><dd className="mono">{book.snapshot.updateId}</dd></div>}
        {!book.snapshot.updateId && <div><dt>Kraken timestamps</dt><dd>Signed per level</dd></div>}
        <div><dt>Trusted signer</dt><dd className="mono signer" title={book.snapshot.signer}>{book.snapshot.signer.slice(0, 10)}…{book.snapshot.signer.slice(-8)}</dd></div>
      </dl>
      <button className="button secondary" onClick={() => saveJson(`routewitness-${book.snapshot.venue}-primus.json`, book.proof)}>
        <Icon name="download" /> Original attestation
      </button>
    </> : <p className="empty">Select a venue with verified evidence.</p>}
  </div>;
}

export function App() {
  const operatorView = new URLSearchParams(location.search).get('view') === 'operator';
  const [venue, setVenue] = useState<Venue>('binance');
  const [books, setBooks] = useState<Partial<Record<Venue, Book>>>({});
  const [bookErrors, setBookErrors] = useState<Partial<Record<Venue, string>>>({});
  const [now, setNow] = useState(Date.now);
  const [order, setOrder] = useState<OrderInput>({ side: 'buy', quantityBtc: '0.50', feeBps: '10' });
  const [captureEnabled, setCaptureEnabled] = useState(false);
  const [operatorToken, setOperatorToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [captureStatus, setCaptureStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [section, setSection] = useState(() => location.hash || '#benchmark');

  useEffect(() => {
    let current = true;
    for (const item of VENUES) {
      void getBook(item).then((book) => {
        if (current) setBooks((prior) => ({ ...prior, [item]: book }));
      }).catch(() => { if (current) setBookErrors((prior) => ({ ...prior, [item]: loadFailure })); });
    }
    if (operatorView) {
      void fetch('/api/status').then((response) => response.json()).then((status) => {
        if (current) setCaptureEnabled(status.liveCaptureEnabled === true);
      }).catch(() => {});
    }
    const interval = setInterval(() => setNow(Date.now()), 10_000);
    const trackSection = () => setSection(location.hash || '#benchmark');
    window.addEventListener('hashchange', trackSection);
    return () => { current = false; clearInterval(interval); window.removeEventListener('hashchange', trackSection); };
  }, [operatorView]);

  const book = books[venue];
  const age = book ? attestationAge(book.snapshot, now).status : null;
  const reference = book ? marketReference(book.snapshot) : null;
  const calculation = useMemo(() => {
    if (!book) return { result: null, error: null };
    try { return { result: simulate(book.snapshot, order), error: null }; }
    catch (error) { return { result: null, error: error instanceof Error ? error.message : 'Invalid hypothetical order.' }; }
  }, [book, order]);

  async function refresh() {
    setBusy(true);
    setCaptureStatus(null);
    try {
      const fresh = await getBook(venue, operatorToken.trim());
      setBooks((previous) => ({ ...previous, [venue]: fresh }));
      setNow(Date.now());
      setCaptureStatus({ text: fresh.origin === 'cache' ? 'A recent signed capture was reused.' : 'A new Primus proof was verified.' });
    } catch (error) {
      setCaptureStatus({ text: error instanceof Error ? error.message : 'Capture failed.', error: true });
    } finally { setBusy(false); }
  }

  function downloadReceipt() {
    if (!book || !calculation.result) return;
    saveJson(`routewitness-${venue}-receipt.json`, createReceipt(book.proof, order));
  }

  return <>
    <header className="site-header">
      <div className="container header-content">
        <a className="brand" href="#benchmark"><img src="/routewitness-logo.svg" width="34" height="34" alt="" />RouteWitness</a>
        <nav aria-label="Product navigation">
          {[['#benchmark', 'Benchmark'], ['#compare', 'Venues'], ['#evidence', 'Evidence']].map(([url, text]) =>
            <a key={url} href={url} className={section === url ? 'active' : ''} aria-current={section === url ? 'location' : undefined}>{text}</a>)}
        </nav>
        <a className="header-verified" href="#evidence"><Icon name="shield" />{book ? 'Primus verified' : 'Proof status'}</a>
      </div>
    </header>

    <main className="container">
      <section id="benchmark" className="workspace" aria-labelledby="benchmark-title">
        <div className="hero">
          <div><h1 id="benchmark-title">Execution benchmark</h1>
            <p>Estimate hypothetical execution from independently verifiable order books.</p>
          </div>
          <a className="button secondary hero-action" href="#evidence">Verify a receipt <Icon name="arrow" /></a>
        </div>

        <div className="market-strip">
          <div className="market-identity"><div className="asset-mark" aria-hidden="true">₿</div>
            <div><strong>BTC<span> / </span>USDT</strong><small>Spot market</small></div></div>
          <div className="venue-control" aria-label="Select venue">
            {VENUES.map((item) => <button key={item} type="button" className={item === venue ? 'selected' : ''}
              aria-pressed={item === venue} onClick={() => { setVenue(item); setCaptureStatus(null); }} disabled={busy}>{MARKETS[item].name}</button>)}
          </div>
          <div className="market-provenance">
            {book && <><span className={`proof-status ${age === 'recent' ? 'recent' : ''}`}><i />{age === 'recent' ? 'Recent attestation' : age === 'future' ? 'Clock mismatch' : 'Historical capture'}</span>
              <strong>{utcTime(book.snapshot.signedAttestationTimeMs)}</strong></>}
          </div>
        </div>

        {operatorView && captureEnabled && <details className="operator-panel">
          <summary>Live market capture</summary>
          <div className="operator-fields">
            <label>Capture token <input type="password" autoComplete="off" value={operatorToken} onChange={(event) => setOperatorToken(event.target.value)} /></label>
            <button className="button secondary" onClick={() => { void refresh(); }} disabled={busy || !operatorToken.trim()}>
              <Icon name="refresh" /> {busy ? 'Capturing…' : `Capture ${MARKETS[venue].name}`}
            </button>
          </div>
          {captureStatus && <p aria-live="polite" className={captureStatus.error ? 'warning-text' : ''}>{captureStatus.text}</p>}
        </details>}

        {reference && <div className="market-stats">
          <Stat label="Midpoint"><span>{numberText(reference.midpointUsdt, 3, 2)}</span> <small>USDT</small></Stat>
          <Stat label="Best bid"><span className="bid-text">{numberText(reference.bestBidUsdt, 3, 2)}</span> <small>USDT</small></Stat>
          <Stat label="Best ask"><span className="ask-text">{numberText(reference.bestAskUsdt, 3, 2)}</span> <small>USDT</small></Stat>
          <Stat label="Spread"><span>{numberText(reference.spreadUsdt, 4, 2)}</span> <small>USDT</small></Stat>
        </div>}

        <div className="work-grid">
          {book ? <DepthPanel key={venue} snapshot={book.snapshot} /> : <div className="panel empty" aria-live="polite">{bookErrors[venue] ?? 'Verifying the signed order book…'}</div>}
          <aside className="panel simulate-panel" aria-labelledby="simulation-title">
            <div className="panel-head"><div><h2 id="simulation-title">Simulate execution</h2><p>Market order · {MARKETS[venue].name}</p></div></div>
            <div className="order-controls">
              <div className="direction" aria-label="Order direction">
                {(['buy', 'sell'] as Direction[]).map((side) =>
                  <button key={side} type="button" className={order.side === side ? `selected ${side}` : ''} aria-pressed={order.side === side}
                    onClick={() => setOrder({ ...order, side })}>{side === 'buy' ? 'Buy' : 'Sell'}</button>)}
              </div>
              <div className="inputs">
                <label>Order amount<div className="field"><input aria-label="Order amount" inputMode="decimal" value={order.quantityBtc}
                  maxLength={17} onChange={(event) => setOrder({ ...order, quantityBtc: event.target.value })} /><span>BTC</span></div></label>
                <label>Fee assumption<div className="field"><input aria-label="Fee assumption" inputMode="decimal" value={order.feeBps}
                  maxLength={14} onChange={(event) => setOrder({ ...order, feeBps: event.target.value })} /><span>bps</span></div></label>
              </div>
            </div>
            {calculation.error && <p role="alert" className="input-error">{calculation.error}</p>}
            {calculation.result && <Result result={calculation.result} order={order} />}
            <button className="button primary receipt-download" disabled={!calculation.result} onClick={downloadReceipt}><Icon name="download" /> Download receipt</button>
          </aside>
        </div>
      </section>

      <Comparisons books={books} order={order} now={now} />
      <section id="evidence" className="page-section" aria-labelledby="evidence-title">
        <div className="section-head"><div><h2 id="evidence-title">Evidence and verification</h2>
          <p>Authenticate the market data, then check the calculation independently.</p></div></div>
        <div className="evidence-grid"><ReceiptVerifier /><SourceEvidence book={book} /></div>
        <details className="reviewer">
          <summary>How to use RouteWitness</summary>
          <ol>
            <li>Select a venue and enter a hypothetical buy or sell size and fee assumption.</li>
            <li>Download the receipt and import it above to verify the original attestation and reproduce the estimate.</li>
            <li>Check the source and signed time. Archived proofs remain verifiable. Binance provides an update ID and Kraken provides per-level timestamps.</li>
          </ol>
          <p>The exchange supplies market data, and Primus authenticates the captured prices and quantities. The order size and assumed fee come from your inputs. The estimate uses only signed liquidity and represents a hypothetical fill.</p>
        </details>
      </section>
    </main>

    <footer className="site-footer"><div className="container"><span>RouteWitness</span><span>Verify the market. Validate the execution estimate.</span></div></footer>
  </>;
}
