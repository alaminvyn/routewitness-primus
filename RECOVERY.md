# Stage 1 recovery

Use this workspace and the test report as the starting point. The local private credential file is `.local/primus.env` with mode 0600. The workspace ignores that directory and the Builder reference archive. If recovering on another machine, provision a dedicated Primus App ID and App Secret in a private local file or backend secret manager through the owner-authorized Developer Hub flow.

## Install and check quota

The observed runtime was Node.js 24.22.3 on Apple Silicon with pnpm 11.25.0. Restore the pinned dependencies:

```sh
pnpm install --frozen-lockfile --ignore-scripts
node --env-file=.local/primus.env stage1/quota.cjs
```

The package has a WebAssembly backend that initializes without a native build. The pnpm package extension supplies `tslib`, a runtime import the published SDK omits from its runtime dependencies.

## Capture

Run from the workspace root. The SDK may produce diagnostic logs, so collect them in the private ignored directory. Only share reviewed and redacted excerpts.

```sh
umask 077
/path/to/standalone/node --env-file=.local/primus.env stage1/capture.cjs binance 3 native mpctls retry > .local/binance-retry.log 2>&1
```

The optional third argument selects `wasm` or `native`. The optional fourth argument selects `proxytls` or `mpctls`. Native MPC-TLS succeeded for both venues. For Apple Silicon native mode, use an official standalone Node.js binary and build the SDK addon in its installed package directory with `node-gyp@11.2.0 rebuild`. The Node.js executable bundled with ChatGPT Desktop rejected the compiled addon under macOS library validation. The checksum-verified standalone Node.js binary loaded it successfully.

The public HTTPS snapshots can be retained as separate connectivity evidence. A successful proof run writes its original output under `evidence/` after the official verifier and a credential-content check pass. The filename uses the venue and requested levels per side. Supply a new fifth-argument label, such as `retry`, to preserve both the original and the new capture.

## Replay

Run with an actual saved attestation:

```sh
node stage1/replay.cjs binance 3 evidence/binance-3-level-attestation.json
```

Offline replay checks the source and signer, tests deliberate changes, and recomputes an estimate from the signed fields. Use the actual venue and signed depth when replaying a Kraken proof.
