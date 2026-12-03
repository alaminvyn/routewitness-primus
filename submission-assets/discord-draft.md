# Discord submission draft

Hi Primus Builders, I’m sharing **RouteWitness**, a BTC/USDT pre-trade benchmark built with Primus zkTLS. It authenticates public Binance and Kraken order-book depth with native MPC-TLS, estimates hypothetical execution from signed liquidity, and exports receipts that reviewers can verify independently without a wallet.

- Live reviewer workspace: https://routewitness.vercel.app/
- Public source and signed production evidence: https://github.com/alaminvyn/routewitness-primus
- Attached: `RouteWitness_Primus_Builder_Submission.pdf`

To try it, select a venue, enter a hypothetical order size, download a receipt, and verify it under **Evidence**. The app shows each attestation time and leaves venues unranked because a common exchange snapshot time is unavailable.
