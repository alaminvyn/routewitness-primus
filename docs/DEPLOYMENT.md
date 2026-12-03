# Deployment and operations

The application runs on Node.js 24 with pnpm 11.25.0. The public benchmark and offline receipt verifier can run without capture credentials.

## Local live capture

1. Install dependencies and build the site as described in the [README](../README.md).
2. Build the native Primus addon with `node hosting/build-native.cjs`. Use standalone Node.js on a supported machine. The addon was tested on Apple Silicon macOS and x86-64 Linux.
3. Set `PRIMUS_APP_ID`, `PRIMUS_APP_SECRET`, and `ROUTEWITNESS_CAPTURE_TOKEN` in a private environment file. Provision a dedicated token of at least 32 characters. Keep the values out of source control and build logs.
4. Start the app with `pnpm start`. Open `http://127.0.0.1:8787/?view=operator` to access live capture controls. The query parameter controls visibility. The capture API independently checks the operator token on every request.

The default local SQLite ledger lives at `.local/proofs.sqlite`. Set `ROUTEWITNESS_DB` to use a separate path.

## Hosted deployment

Production uses a Vercel Hobby Node.js function with a linked private Blob store. Set the three capture variables as sensitive runtime values. The Blob integration supplies `BLOB_READ_WRITE_TOKEN`. Capture is unavailable if required credentials are missing.

Deploy from the linked Vercel project with `vercel deploy --prod`. Keep the same store across deployments to preserve the attempt counter, lock and latest proofs. The ledger defaults to 12 lifetime capture attempts and can be configured from 0 to 24 with `ROUTEWITNESS_CAPTURE_BUDGET`. This application limit is separate from the provider quota. Production capture controls are available at `/?view=operator`.

Check public `GET /api/status` and `GET /api/books/binance` or `GET /api/books/kraken` after deployment. These requests do not generate a proof. Verify saved receipts with `pnpm verify`. A response with `origin: cache` serves a stored proof. The API falls back to bundled signed evidence when cache reads fail and blocks new capture when it cannot safely reserve quota.
