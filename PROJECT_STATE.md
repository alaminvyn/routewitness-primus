# RouteWitness project state

## Stage 1 — Conditional pass

On December 3, 2026, the official Primus Core SDK generated and verified genuine BTC/USDT attestations for Binance and Kraken, with 20 signed levels per side on Binance and three on Kraken. Offline replay reproduced a hypothetical two-level buy from each proof and rejected signed-field changes and unauthorized signers.

Free-host end-to-end capture remains unverified. Vercel Hobby is a candidate for a personal, non-commercial deployment and the proposed hostname returned `DEPLOYMENT_NOT_FOUND` at the time of the check. The successful tests used native MPC-TLS, and Vercel's Amazon Linux build image is outside the SDK's automatic native build configuration. The project is at the owner approval checkpoint for Stage 2 and a hosted proof test using the project's credentials.

- [Live test report](docs/TEST_REPORT.md)
- [Capture observations](evidence/capture-results.json)
- [Trust model](docs/TRUST_MODEL.md)
- [Recovery](RECOVERY.md)
