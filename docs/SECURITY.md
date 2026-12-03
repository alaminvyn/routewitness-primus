# Security and quota protection

- Anyone can retrieve and replay signed public order books. The capture controls are available in the operator view. Every new capture request requires the dedicated operator token. The server compares hashed, fixed-length token values in constant time. The public benchmark requires no wallet.
- Capture recognizes fixed Binance and Kraken BTC/USDT GET URLs. The server has no arbitrary-URL or private market API.
- After a durable reservation, the worker enforces a 105-second hard timeout. The ledger allows one active capture, one request per venue per minute, four attempts per hour and a configurable total budget capped at 24. Production defaults to twelve lifetime attempts in the ledger. Failures consume a reservation. Cache hits consume none. A valid proof can be reused for 90 seconds. Each deployment keeps the same private ledger.
- Production runtime credentials are server-side. The app secret and separate operator token are Vercel sensitive variables. The operator control sends the operator token in an authorization header on request and keeps it in memory. The Primus App ID and App Secret are never bundled or sent to the browser. Credentials, raw logs, SQLite state and local deployment state are excluded from version control.
- The proof verifier pins Primus's production attestor and exact supported signed source and descriptors. It checks signed disclosure conditions and prevents prices or quantities from unsigned documents entering receipt calculation.
- A receipt's signature authenticates the original market proof. The application identifies changed derived values by replay. User parameters remain user inputs. Anyone can deliberately build a different internally consistent receipt with other hypothetical parameters.
- Imported receipts are limited to 128 KiB in the browser and CLI. Browser import runs locally and does not upload the file.

The production dependency audit recorded one low-severity advisory in the transitive `elliptic` dependency, with no published patched version at the time of the check. See the [advisory](https://github.com/advisories/GHSA-848j-6mx2-7j84).
