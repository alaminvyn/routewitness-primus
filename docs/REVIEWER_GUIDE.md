# RouteWitness user guide

Open [RouteWitness](https://routewitness.vercel.app/) and select Binance or Kraken in the BTC/USDT market. Enter a buy or sell size and an assumed fee in basis points. Expand the depth table to see all signed levels. An order larger than the disclosed side of the book produces a partial fill.

Download the receipt and select it in **Evidence and verification**. A matched result means the Primus signature and trusted signer verify, the market and extraction rules match, and the estimate recomputes from the original attestation and recorded inputs. Under **Source evidence**, you can download the original Primus proof.

The venue table replays the same order parameters for both venues. Check the attestation times and exchange-time notice before interpreting the table.

You can independently verify a receipt or raw proof after installing the pinned dependencies:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify path/to/receipt.json
pnpm verify evidence/binance-20-level-attestation.json
```

For a quick tamper check, change only `execution.netQuoteUsdt` in a downloaded copy and import it again. It should report that the execution differs from independent replay. You can also change an authenticated price inside the original proof's `data` string to test signature rejection.
