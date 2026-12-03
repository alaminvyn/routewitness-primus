# Limitations

- The app estimates hypothetical market orders from signed L2 depth. It cannot establish trade completion, order priority, latency-to-fill or a future executable price.
- Only BTC/USDT spot is supported. Binance captures twenty levels per side. Kraken captures three levels per side. The exchange may return more rows than Primus disclosed in a proof.
- Binance supplies an update ID. Kraken supplies per-level timestamps. Neither proves a common matching-engine snapshot time across exchanges. The interface never ranks a best venue.
- The estimate uses only disclosed levels. When liquidity runs out, any unfilled quantity remains explicit. The model uses the stated fee assumption and excludes venue-specific account fees, fee tiers, routing and taxes.
- The Enterprise SDK trusts Primus's production attestor. Signer rotation or an upstream response schema change requires a reviewed verifier update. Capture also depends on availability and geography for the host, exchange and attestor.
- Free plan and Primus trial quotas bound new capture. Archived evidence and independent receipt replay are still useful after exhaustion.
