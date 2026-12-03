"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PrimusCoreTLS } = require("@primuslabs/zktls-core-sdk");
const { BigNumber, Wallet, utils } = require("ethers");
const { markets, rulesFor } = require("./capture.cjs");

const TRUSTED_SIGNER = "0x5Ed3176045F68617B0958a61ac1868875C98C14d";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const SCALE = 100_000_000n;
const verifier = new PrimusCoreTLS();

function verifySignature(attestation) {
  try {
    return verifier.verifyAttestation(attestation) === true;
  } catch {
    return false;
  }
}

function units(value) {
  assert.match(String(value), /^\d+(?:\.\d{1,8})?$/, "Expected an exact decimal with at most eight places");
  const [whole, fraction = ""] = String(value).split(".");
  const amount = BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, "0"));
  assert(amount > 0n, "Order-book fields must be positive");
  return amount;
}

function exact(value, places) {
  const text = value.toString().padStart(places + 1, "0");
  return `${text.slice(0, -places)}.${text.slice(-places)}`;
}

function extract(attestation, market, count) {
  assert(verifySignature(attestation), "Primus verifier rejected the signature or signer");
  assert.equal(attestation.recipient, ZERO_ADDRESS);
  assert.equal(attestation.request.url, market.url);
  assert.equal(attestation.request.header, "");
  assert.equal(attestation.request.method, "GET");
  assert.equal(attestation.request.body, "");
  // Primus 0.3.9 encodes the requested JSON extraction as an empty parseType.
  const rules = rulesFor(market, count).map((rule) => ({ ...rule, parseType: "" }));
  assert.deepEqual(attestation.reponseResolve.map(({ keyName, parseType, parsePath }) => ({
    keyName, parseType, parsePath,
  })), rules);
  assert.deepEqual(JSON.parse(attestation.attConditions), rules.map(({ keyName, parsePath }) => ({
    op: "REVEAL_STRING", field: parsePath, reveal_id: keyName,
  })));
  const raw = JSON.parse(attestation.data);
  assert.deepEqual(Object.keys(raw).sort(), rules.map(({ keyName }) => keyName).sort());

  const book = {};
  for (const side of ["bids", "asks"]) {
    book[side] = Array.from({ length: count }, (_, index) => {
      const price = raw[`${side}_${index}_price`];
      const quantity = raw[`${side}_${index}_quantity`];
      assert.equal(typeof price, "string");
      assert.equal(typeof quantity, "string");
      return { price: units(price), quantity: units(quantity) };
    });
    for (let index = 1; index < count; index += 1) {
      const previous = book[side][index - 1].price;
      const current = book[side][index].price;
      assert(side === "bids" ? previous > current : previous < current, "Depth prices must be strictly ordered");
    }
  }
  assert(book.bids[0].price < book.asks[0].price, "Book must be uncrossed");
  if (market === markets.binance) assert.match(raw.lastUpdateId, /^\d+$/);
  if (market === markets.kraken) {
    for (const rule of rules.filter(({ keyName }) => keyName.endsWith("_levelTime"))) {
      assert.match(raw[rule.keyName], /^\d{10}$/);
    }
  }
  const signedTimestamp = Number(attestation.timestamp);
  assert(Number.isSafeInteger(signedTimestamp) && signedTimestamp >= 1_000_000_000_000);
  return { book, raw, signedTimestamp };
}

function replayBuy(asks) {
  const [first, second] = asks;
  const secondFill = (second.quantity + 1n) / 2n;
  const size = first.quantity + secondFill;
  let remaining = size;
  let quote = 0n;
  let usedLevels = 0;
  for (const level of asks) {
    if (remaining === 0n) break;
    const fill = level.quantity < remaining ? level.quantity : remaining;
    quote += level.price * fill;
    remaining -= fill;
    usedLevels += 1;
  }
  assert.equal(remaining, 0n);
  assert.equal(usedLevels, 2);
  // Independently recompute the two fills with a different arithmetic implementation.
  const independentlyReplayed = BigNumber.from(first.price.toString())
    .mul(first.quantity.toString())
    .add(BigNumber.from(second.price.toString()).mul(secondFill.toString())).toString();
  assert.equal(quote.toString(), independentlyReplayed);
  const weightedPrice = (quote + size / 2n) / size;
  return {
    sizeBtc: exact(size, 8),
    filledLevels: usedLevels,
    quoteNotionalUsdt: exact(quote, 16),
    weightedPriceUsdtPerBtc: exact(weightedPrice, 8),
    independentReproduction: true,
  };
}

async function run() {
  const [venue, countText, filename] = process.argv.slice(2);
  const count = Number(countText);
  const market = Object.hasOwn(markets, venue) && markets[venue];
  assert(market && [2, 3, 5, 20].includes(count) && filename,
    "Usage: node stage1/replay.cjs <binance|kraken> <levels> <attestation.json>");
  const attestation = JSON.parse(fs.readFileSync(filename, "utf8"));
  const { book, raw, signedTimestamp } = extract(attestation, market, count);

  const sdkDir = path.dirname(require.resolve("@primuslabs/zktls-core-sdk"));
  const { encodeAttestation } = require(path.join(sdkDir, "utils"));
  const signedDigest = encodeAttestation(attestation);
  assert.equal(utils.recoverAddress(signedDigest, attestation.signatures[0]).toLowerCase(),
    TRUSTED_SIGNER.toLowerCase());
  assert.equal(attestation.attestors[0].attestorAddr.toLowerCase(), TRUSTED_SIGNER.toLowerCase());

  const mutate = (callback) => {
    const changed = structuredClone(attestation);
    callback(changed);
    assert(!verifySignature(changed), "Mutated proof unexpectedly verified");
  };
  for (const field of ["asks_0_price", "asks_0_quantity"]) {
    const value = exact(units(raw[field]) + 1n, 8);
    mutate((proof) => { proof.data = JSON.stringify({ ...raw, [field]: value }); });
  }
  mutate((proof) => { proof.request.url = proof.request.url.replace(/BTCUSDT|XBTUSDT/, "ETHUSDT"); });
  mutate((proof) => { proof.request.url = proof.request.url.replace(new URL(market.url).hostname, "example.com"); });
  mutate((proof) => { proof.timestamp = signedTimestamp + 1; });
  mutate((proof) => { proof.reponseResolve[0].parsePath = "$.different"; });
  mutate((proof) => {
    const signature = utils.arrayify(proof.signatures[0]);
    signature[0] ^= 1;
    proof.signatures[0] = utils.hexlify(signature);
  });

  const outsider = Wallet.createRandom();
  const outsiderSig = utils.joinSignature(outsider._signingKey().signDigest(signedDigest));
  assert.equal(utils.recoverAddress(signedDigest, outsiderSig), outsider.address);
  mutate((proof) => {
    proof.signatures[0] = outsiderSig;
    proof.attestors[0].attestorAddr = outsider.address;
  });

  console.log(JSON.stringify({
    venue,
    source: attestation.request.url,
    signer: TRUSTED_SIGNER,
    signedAttestationTime: new Date(signedTimestamp).toISOString(),
    levelsPerSide: count,
    sdkVerified: true,
    rejections: ["modified price", "modified quantity", "modified market", "modified source hostname",
      "modified timestamp", "modified extraction path", "invalid signature", "valid signature from another signer"],
    replay: replayBuy(book.asks),
  }, null, 2));
}

void run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
