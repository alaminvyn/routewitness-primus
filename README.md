# RouteWitness

**Verify the market. Validate the execution estimate.**

RouteWitness is a wallet-free BTC/USDT pre-trade execution benchmark. It authenticates public Binance and Kraken depth with Primus zkTLS, simulates hypothetical orders against signed liquidity, and exports receipts reviewers can verify independently.

[Production application](https://routewitness.vercel.app/) · [Reviewer guide](docs/REVIEWER_GUIDE.md) · [Test report](docs/TEST_REPORT.md) · [Final audit](docs/FINAL_AUDIT.md) · [Builder submission PDF](submission-assets/RouteWitness_Primus_Builder_Submission.pdf)

## Try the evidence

- [Production Binance proof](evidence/binance-production-attestation.json) and [replayable receipt](evidence/binance-production-receipt.json)
- [Production Kraken proof](evidence/kraken-production-attestation.json) and [replayable receipt](evidence/kraken-production-receipt.json)
- [Desktop view](submission-assets/desktop.png) and [360 px mobile view](submission-assets/mobile-360.png)

A signed attestation time identifies when Primus attested the response. It does not establish the exact exchange snapshot time. The app withholds venue rankings and marks partial fills when disclosed liquidity is exhausted.

## Run locally

Use standalone Node.js 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm start
```

Open the local server at `http://127.0.0.1:8787`. The archive and receipt verifier work without credentials. See [recovery](RECOVERY.md) to enable operator capture or restore production.

```sh
pnpm test
pnpm verify evidence/binance-production-receipt.json
```

[Architecture](docs/ARCHITECTURE.md) · [Trust model](docs/TRUST_MODEL.md) · [Security](docs/SECURITY.md) · [Limitations](docs/LIMITATIONS.md) · [Project state](PROJECT_STATE.md)
