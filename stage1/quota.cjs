"use strict";

const path = require("node:path");

const appId = process.env.PRIMUS_APP_ID;
if (!appId) {
  console.error("Dedicated Primus application ID is required.");
  process.exit(1);
}

const sdkDir = path.dirname(require.resolve("@primuslabs/zktls-core-sdk"));
// This is the same quota check the pinned SDK runs before every attestation.
const { getAppQuote } = require(path.join(sdkDir, "api"));

void getAppQuote({ appId }).then(({ rc, result }) => {
  const remaining = result?.remainingQuota;
  const expiry = result?.expiryTime;
  if (rc !== 0 || !/^\d{1,9}$/.test(String(remaining)) ||
      (expiry !== null && !/^\d{1,14}$/.test(String(expiry)))) {
    throw new Error("Primus quota response could not be verified.");
  }
  console.log(JSON.stringify({
    remaining: Number(remaining),
    expiryTimeMs: expiry === null ? null : Number(expiry),
  }));
}).catch(() => {
  console.error("Primus quota lookup failed.");
  process.exitCode = 1;
});
