# RouteWitness

**Verify the market. Validate the execution estimate.**

RouteWitness is a BTC/USDT pre-trade execution benchmark. It authenticates public Binance and Kraken order books with Primus zkTLS, estimates hypothetical fills against signed liquidity, and exports receipts for independent verification.

[Open RouteWitness](https://routewitness.vercel.app/) · [User guide](docs/REVIEWER_GUIDE.md) · [Product and technical overview (PDF)](docs/assets/RouteWitness_Product_Overview.pdf) · [Test report](docs/TEST_REPORT.md)

## Verified receipts and screenshots

- [Production Binance proof](evidence/binance-production-attestation.json) and [replayable receipt](evidence/binance-production-receipt.json)
- [Production Kraken proof](evidence/kraken-production-attestation.json) and [replayable receipt](evidence/kraken-production-receipt.json)
- [Desktop view](docs/assets/desktop.png) and [360 px mobile view](docs/assets/mobile-360.png)

A signed attestation time identifies when Primus attested the response. It does not establish the exact exchange snapshot time. The app withholds venue rankings and marks partial fills when disclosed liquidity is exhausted.

## Run locally

Use standalone Node.js 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm start
```

Open the local server at `http://127.0.0.1:8787`. The archive and receipt verifier work without credentials. See [deployment and operations](docs/DEPLOYMENT.md) to configure live capture.

```sh
pnpm test
pnpm verify evidence/binance-production-receipt.json
```

[Architecture](docs/ARCHITECTURE.md) · [Trust model](docs/TRUST_MODEL.md) · [Security](docs/SECURITY.md) · [Limitations](docs/LIMITATIONS.md)
