# RouteWitness

RouteWitness investigates whether a reviewer can authenticate public market depth and independently reproduce a hypothetical execution estimate. This workspace contains the **Stage 1 feasibility checkpoint**.

- [Project state](PROJECT_STATE.md) records the gate and approval status.
- [Live test report](docs/TEST_REPORT.md) records observed outcomes and evidence.
- [Trust model](docs/TRUST_MODEL.md) explains the signed inputs and signer check.
- [Recovery](RECOVERY.md) gives commands to repeat capture and offline replay.

The proof harness is limited to the predefined BTC/USDT public order books. It requires no exchange keys, wallet, or trade access.
