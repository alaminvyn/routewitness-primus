"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PrimusCoreTLS } = require("@primuslabs/zktls-core-sdk");

const markets = {
  binance: {
    url: "https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=20",
    root: "$",
    marker: { keyName: "lastUpdateId", parseType: "json", parsePath: "$.lastUpdateId" },
  },
  kraken: {
    url: "https://api.kraken.com/0/public/Depth?pair=XBTUSDT&count=20",
    root: "$.result.XBTUSDT",
  },
};

function rulesFor(market, levelCount) {
  const rules = market.marker ? [market.marker] : [];
  for (const side of ["bids", "asks"]) {
    for (let index = 0; index < levelCount; index += 1) {
      const fields = market === markets.kraken ? ["price", "quantity", "levelTime"] : ["price", "quantity"];
      fields.forEach((field, column) => rules.push({
        keyName: `${side}_${index}_${field}`,
        parseType: "json",
        parsePath: `${market.root}.${side}[${index}][${column}]`,
      }));
    }
  }
  return rules;
}

async function capture() {
  const [venue = "binance", levels = "3", backend = "native", mode = "mpctls", runLabel = ""] = process.argv.slice(2);
  const market = Object.hasOwn(markets, venue) && markets[venue];
  const levelCount = Number(levels);
  if (!market || ![2, 3, 5, 20].includes(levelCount)) {
    throw new Error("Choose binance or kraken and 2, 3, 5, or 20 levels.");
  }
  if (!["wasm", "native"].includes(backend) || !["proxytls", "mpctls"].includes(mode)) {
    throw new Error("Choose a supported SDK backend and TLS mode.");
  }
  if (runLabel && !/^[a-z0-9-]{1,24}$/.test(runLabel)) throw new Error("Invalid run label.");
  const suffix = runLabel ? `-${runLabel}` : "";
  const filename = path.join("evidence", `${venue}-${levelCount}-level-attestation${suffix}.json`);
  if (fs.existsSync(filename)) throw new Error("An attestation already exists at the requested path.");
  const appId = process.env.PRIMUS_APP_ID;
  const appSecret = process.env.PRIMUS_APP_SECRET;
  if (!appId || !appSecret) throw new Error("Dedicated Primus credentials are required.");
  const sdk = new PrimusCoreTLS();
  const started = Date.now();
  const initialized = await sdk.init(appId, appSecret, { backend });
  if (initialized !== true && (typeof initialized !== "string" || JSON.parse(initialized).retcode !== "0")) {
    throw new Error("Primus initialization was rejected.");
  }
  console.log(`Primus ${backend} initialized.`);

  const request = { url: market.url, method: "GET", header: { Accept: "application/json" }, body: "" };
  const proofRequest = sdk.generateRequestParams(request, rulesFor(market, levelCount), {
    attMode: { algorithmType: mode, resultType: "plain" },
  });
  const requestedAt = Date.now();
  const proof = await sdk.startAttestation(proofRequest, { timeout: mode === "mpctls" ? 90_000 : 50_000 });
  const completedAt = Date.now();
  const content = JSON.stringify(proof, null, 2);
  if (content.includes(appId) || content.includes(appSecret) || content.includes(appSecret.replace(/^0x/, ""))) {
    throw new Error("Credential material in proof output. Evidence was withheld.");
  }
  if (!sdk.verifyAttestation(proof)) throw new Error("The official verifier rejected the attestation.");
  fs.writeFileSync(filename, content + "\n", { flag: "wx" });
  console.log(JSON.stringify({
    venue,
    backend,
    mode,
    requestedAt,
    completedAt,
    requestedLevelsPerSide: levelCount,
    durationMs: Date.now() - started,
    attestationFile: filename,
    sdkVerified: true,
  }));
}

module.exports = { markets, rulesFor };

if (require.main === module) {
  const abort = setTimeout(() => {
    console.error("Stage 1 hard timeout.");
    process.exit(1);
  }, 110_000);
  void capture().then(() => {
    clearTimeout(abort);
    process.exit(0);
  }, (error) => {
    clearTimeout(abort);
    const code = /^-?\d{1,10}(?::\d{1,6})?$/.test(String(error.code)) ? String(error.code) : "unavailable";
    const status = error.data?.details;
    const diagnostics = {};
    for (const phase of ["initialization", "offline", "online", "errlog"]) {
      const candidate = status?.[phase]?.status ?? status?.[phase]?.code;
      if (/^-?\d{1,12}$/.test(String(candidate))) diagnostics[phase] = String(candidate);
      const description = status?.[phase]?.statusDescription;
      if (typeof description === "string" && /^[A-Z_ ]{1,32}$/.test(description)) {
        diagnostics[`${phase}Status`] = description;
      }
    }
    console.error(JSON.stringify({ kind: "proof-failed", code, diagnostics }));
    process.exit(1);
  });
}
