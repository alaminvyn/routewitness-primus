# Stage 1 live test report

**Date:** December 3, 2026 (Asia/Dhaka)
**Gate:** Conditional pass. The live proof, signer verification, authenticated replay and tamper checks passed for both venues on a local runtime. A live free-host capture remains unverified.

## Endpoint access

| Venue | Exact public request | Result |
|---|---|---|
| Binance | `GET https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=20` | HTTP 200, 20 bid and 20 ask rows, update ID, no snapshot timestamp in the body |
| Kraken | `GET https://api.kraken.com/0/public/Depth?pair=XBTUSDT&count=20` | HTTP 200, empty error array, 20 bid and 20 ask rows under `result.XBTUSDT`, per-level timestamps |

The raw public JSON bodies and selected HTTP headers are in [evidence](../evidence/). HTTP metadata was filtered to remove cookies and request identifiers. These two direct API responses are connectivity evidence. The signed proofs came from later SDK requests.

[Binance public market-data guidance](https://developers.binance.com/en/docs/products/spot/rest-api) · [Kraken L2 depth API](https://docs.kraken.com/api-reference/market-data/get-order-book)

## Live attestation and verification

| Check | Result | Evidence |
|---|---|---|
| Binance MPC-TLS capture and verification | PASS. Three signed prices and quantities per side plus the update ID | [Raw proof](../evidence/binance-3-level-attestation.json) |
| Binance full 20-level native capture | PASS. Twenty signed prices and quantities per side plus the update ID. Offline verification and all eight rejection checks passed | [Raw proof](../evidence/binance-20-level-attestation.json), [Replay](../evidence/binance-20-level-replay.json) |
| Kraken MPC-TLS capture and verification | PASS. Three signed prices, quantities and timestamps per side | [Raw proof](../evidence/kraken-3-level-attestation.json) |
| Official verifier and signer trust | PASS. Both proofs recovered the SDK's production attestor. A mathematically valid replacement signature from a different signer was rejected | [Replay source](../stage1/replay.cjs) |
| Signed source and market binding | PASS. Hostname and pair changes independently failed verification. The replay also checked each input URL and required response path | [Binance replay](../evidence/binance-3-level-replay.json), [Kraken replay](../evidence/kraken-3-level-replay.json) |
| Signed timestamp | PASS. Each signed attestation time fell inside its observed local capture interval. A 1 ms change failed verification | [Capture times](../evidence/capture-results.json) |
| Price, quantity, extraction path and signature changes | PASS. Each mutation was rejected on both genuine proofs | [Binance replay](../evidence/binance-3-level-replay.json), [Kraken replay](../evidence/kraken-3-level-replay.json) |
| Independently reproducible depth-based estimate | PASS. The offline replay walked the authenticated asks using scaled integers. A separate ethers BigNumber calculation reproduced the exact quote notional for the sample order | [Replay source](../stage1/replay.cjs) |
| Hosted proof generation | UNCONFIRMED. See the hosting check below | |

The initial Binance proof was signed at 10:22:22.031 Dhaka time. Its 0.33984000 BTC buy filled two levels, with a quote notional of 20,109.72274920 USDT and a depth-weighted price of 59,174.09001059 USDT per BTC. The full 20-level Binance proof was signed at 10:27:02.285 Dhaka time. Its 0.27981500 BTC buy filled two levels at 59,145.03001447 USDT per BTC. The Kraken proof was signed at 10:23:36.325 Dhaka time. Its 0.18800000 BTC example filled two levels, with a quote notional of 11,097.52540000 USDT and a depth-weighted price of 59,029.39042553 USDT per BTC. These examples establish reproducibility at each venue. A cross-venue ranking requires equivalent hypothetical inputs and a freshness policy.

## SDK and runtime

- `@primuslabs/zktls-core-sdk` **0.3.9** was npm's published latest at the check. `pnpm@11.25.0` installed the pinned package. Its runtime requires `tslib`, supplied by the lockfile's package extension as **2.8.1**. The separate replay arithmetic used **ethers 5.8.0**.
- **Node.js 24.22.3, macOS Apple Silicon.** The native addon built with node-gyp 11.2.0. The Node.js executable supplied with ChatGPT rejected this addon on the machine's normal code-signature policy. The checksum-verified standalone build loaded it successfully without any change to security settings.
- Two three-level Proxy TLS attempts returned Primus timeout `00002`, one with WebAssembly and one with the native addon. The WebAssembly backend initialized but returned no MPC-TLS proof at either three or 20 Binance levels. Native MPC-TLS produced all three verified proofs in 12.3 s for Binance at three levels, 14.3 s for Binance at 20 and 26.8 s for Kraken at three. Each duration includes SDK initialization. Primus returned HTTP 200 for node discovery and all three official WebSocket routes accepted a handshake.
- The project required a dedicated App ID and App Secret. Primus’s SDK quota check returned 100 remaining trial attestations before the successful runs and 97 afterward. Both responses reported no expiry. [Runtime observations](../evidence/runtime-observations.json)

[Primus backend guide](https://docs.primuslabs.xyz/enterprise/core-sdk/overview/) · [Installation](https://docs.primuslabs.xyz/enterprise/core-sdk/install/) · [Core SDK source](https://github.com/primus-labs/zktls-core-sdk/tree/24b1944f1c53154420649ae9cbe13865d41ab6de) · [Binance depth skill](https://github.com/primus-labs/skills/blob/a954af9b7975f85cf420c627202b07cd533029ca/binance-verifiable-skills/scripts/demo-binance-spot-depth.mjs) · [Primus Rust verification repository](https://github.com/primus-labs/zktls-att-verification/tree/c5f99a42f6ab3a8913dabdcac360a2be6429e945)

## Free hosting check

The Vercel Hobby plan offers Node.js 24.x and up to 300 seconds for Node functions with Fluid compute. The proposed hostname returned HTTP 404 with `DEPLOYMENT_NOT_FOUND`. An unassigned response does not reserve the hostname. Vercel builds with Amazon Linux 2023, and the SDK install hook skips its native build on that platform. The SDK ships an x86-64 Linux shared library. A hosted proof test needs an explicit compatible build and bundle, followed by direct outbound connectivity and latency measurements on the actual runtime. An Ubuntu x86-64 host also matches the SDK's automatic native-build platform check.

[Vercel Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) · [Function limits](https://vercel.com/docs/functions/limitations) · [Build image](https://vercel.com/docs/builds/build-image) · [Primus native installer](https://github.com/primus-labs/zktls-core-sdk/blob/24b1944f1c53154420649ae9cbe13865d41ab6de/native/native-install.js)

## Builder reference

The private November 26, 2026 Builder announcement recommends a document attachment in `#builders-help` and describes weekly reviews that consider integration beyond existing templates, practical utility, completeness and UI. The reference archive stays outside version control. Submission and current eligibility checks belong to the later submission stage.
