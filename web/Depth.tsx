import { useState } from 'react';
import type { Level, Snapshot } from '../shared/proof.ts';
import { numberText } from './display.ts';

function cumulative(levels: Level[]) {
  let size = 0;
  return levels.map((level) => ({ price: Number(level.price), size: (size += Number(level.quantity)) }));
}

export function DepthChart({ snapshot }: { snapshot: Snapshot }) {
  const bids = cumulative(snapshot.bids);
  const asks = cumulative(snapshot.asks);
  const midpoint = (bids[0].price + asks[0].price) / 2;
  const radius = Math.max(midpoint - bids.at(-1)!.price, asks.at(-1)!.price - midpoint) * 1.08;
  const plot = { left: 55, right: 641, top: 22, bottom: 196 };
  const max = Math.max(bids.at(-1)!.size, asks.at(-1)!.size) * 1.07;
  const x = (price: number) => plot.left + (price - (midpoint - radius)) / (2 * radius) * (plot.right - plot.left);
  const y = (size: number) => plot.bottom - size / max * (plot.bottom - plot.top);
  const path = (rows: typeof bids) => rows.map((row, i) => i === 0
    ? `M ${x(row.price)} ${plot.bottom} V ${y(row.size)}`
    : `H ${x(row.price)} V ${y(row.size)}`).join(' ');
  const steps = [1, 0.75, 0.5, 0.25, 0];
  return (
    <svg className="depth-chart" viewBox="0 0 664 239" role="img"
      aria-label={`Signed ${snapshot.venue} order book with ${bids.length} bids and ${asks.length} asks. Horizontal axis price in USDT, vertical axis cumulative BTC.`}>
      <defs>
        <linearGradient id="bid-depth" x2="0" y2="1"><stop stopColor="#5cc6ad" stopOpacity=".28" /><stop offset="1" stopColor="#5cc6ad" stopOpacity=".025" /></linearGradient>
        <linearGradient id="ask-depth" x2="0" y2="1"><stop stopColor="#ef8b8f" stopOpacity=".28" /><stop offset="1" stopColor="#ef8b8f" stopOpacity=".025" /></linearGradient>
      </defs>
      <text x={plot.left} y="11" className="axis-caption">CUMULATIVE BTC</text>
      {steps.map((fraction) => <g key={fraction}>
        <line x1={plot.left} x2={plot.right} y1={y(max * fraction)} y2={y(max * fraction)} className="gridline" />
        <text x={plot.left - 9} y={y(max * fraction) + 4} textAnchor="end">{numberText(max * fraction, 2)}</text>
      </g>)}
      {[-0.9, -0.45, 0, 0.45, 0.9].map((fraction) => {
        const price = midpoint + radius * fraction;
        return <g key={fraction}>
          <line x1={x(price)} x2={x(price)} y1={plot.top} y2={plot.bottom} className={fraction === 0 ? 'midline' : 'gridline'} />
          <text x={x(price)} y="218" textAnchor="middle">{numberText(price, 2)}</text>
        </g>;
      })}
      <path d={`${path(bids)} V ${plot.bottom} Z`} fill="url(#bid-depth)" />
      <path d={`${path(asks)} V ${plot.bottom} Z`} fill="url(#ask-depth)" />
      <path d={path(bids)} fill="none" stroke="#64cdb3" strokeWidth="2" />
      <path d={path(asks)} fill="none" stroke="#f1979a" strokeWidth="2" />
      <text x={plot.right} y="235" className="axis-caption" textAnchor="end">PRICE · USDT</text>
    </svg>
  );
}

export function DepthPanel({ snapshot }: { snapshot: Snapshot }) {
  const [expanded, setExpanded] = useState(false);
  const count = snapshot.bids.length;
  const displayed = expanded ? count : Math.min(5, count);
  return <section className="panel depth-panel" aria-labelledby="depth-title">
    <div className="panel-head">
      <div><h2 id="depth-title">Order book depth</h2><p>{count} authenticated levels per side</p></div>
      <div className="chart-legend"><span className="dot bid-dot" />Bids <span className="dot ask-dot" />Asks</div>
    </div>
    <DepthChart snapshot={snapshot} />
    <div className="book-tables">
      {(['bids', 'asks'] as const).map((side) => <table key={side} className={side}>
        <caption className="sr-only">{side === 'bids' ? 'Bid' : 'Ask'} levels</caption>
        <thead><tr><th>{side === 'bids' ? 'Bid' : 'Ask'} price</th><th>Qty · BTC</th></tr></thead>
        <tbody>{snapshot[side].slice(0, displayed).map((level) => <tr key={level.price}>
          <td title={level.price}>{numberText(level.price, 4, 2)}</td>
          <td title={level.quantity}>{numberText(level.quantity, 8, 4)}</td>
        </tr>)}</tbody>
      </table>)}
    </div>
    {count > 5 && <button type="button" className="text-button expand-depth" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
      {expanded ? 'Show fewer levels' : `Show all ${count} levels`} <span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>}
  </section>;
}
