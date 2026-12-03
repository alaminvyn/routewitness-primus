# Architecture

RouteWitness has a React/TypeScript benchmark, a TypeScript verification and calculation library, and a Node.js capture backend. The browser verifies each attestation before charting depth or calculating a fill. The same verifier and arithmetic replay imported receipts in the browser or on the command line without Primus credentials.

| Component | Responsibility |
|---|---|
| Primus Core SDK 0.3.9 | Native MPC-TLS capture of fixed Binance and Kraken public order-book requests. Official SDK verifier checks each new capture before publication. |
| Browser and CLI verifier | Reconstruct the pinned SDK digest, recover the trusted production signer, enforce market/resolver/condition allowlists, validate signed depth and replay receipt calculations. |
| Calculation library | Walk prices in signed priority order, accumulate exact fixed-point notional, apply the declared fee and report residual quantity. |
| Operator API | Native capture subprocess with a 105-second hard timeout. The client receives only a signed proof or a bounded public error code. |
| Storage | The local Node backend uses a transactional SQLite file. The Vercel backend uses conditional writes to a private Blob ledger to coordinate multiple function instances. |

## Calculation

The engine uses integer atoms with eight decimal places for BTC and price. Notional is accumulated with sixteen decimal places. Buys consume asks from lowest to highest. Sells consume bids from highest to lowest. The engine sums the smaller of remaining quantity and level quantity at each step. Any quantity beyond disclosed liquidity remains unfilled.

The midpoint is the average of best bid and ask. Spread is computed in USDT and basis points. Average execution is quote notional divided by filled BTC. Adverse slippage is relative to midpoint, positive when a buy is more expensive or a sell brings in less. A user-supplied fee in basis points is applied to gross notional, then added to buy cost or subtracted from sale proceeds. Exact outputs and individual fills travel with the receipt.

## Timestamp policy

The signed Primus timestamp describes attestation execution. The app treats an attestation as recent for 90 seconds with five seconds of allowed forward clock skew. The venue table evaluates a 30-second attestation separation window. Neither public API supplies an authenticated exchange-wide snapshot timestamp in these proofs, so the product gives no venue ranking. Historical proofs remain available for explicit replay.
