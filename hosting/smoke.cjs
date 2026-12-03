"use strict";

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { createServer } = require("node:http");
const { once } = require("node:events");
const { readFileSync } = require("node:fs");
const { parseEnv, promisify } = require("node:util");
const { markets } = require("../stage1/capture.cjs");

const exec = promisify(execFile);

async function exchangeStatus(market) {
  try {
    const result = await fetch(market.url, { signal: AbortSignal.timeout(5_000) });
    await result.body?.cancel();
    return result.status;
  } catch {
    return null;
  }
}

function respond(res, status, detail, cache = "none") {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-routewitness-proof-cache": cache,
  });
  res.end(JSON.stringify(detail));
}

async function smoke() {
  const { PRIMUS_APP_ID, PRIMUS_APP_SECRET } = parseEnv(readFileSync(0, "utf8"));
  assert(PRIMUS_APP_ID && PRIMUS_APP_SECRET, "Dedicated credentials are required.");
  const entries = Object.entries(markets);
  const statuses = Object.fromEntries(await Promise.all(entries.map(async ([venue, market]) =>
    [venue, await exchangeStatus(market)])));
  const venue = entries.find(([name]) => statuses[name] === 200)?.[0];
  if (!venue) {
    console.log(JSON.stringify({ kind: "market-access-failed", statuses }));
    process.exitCode = 1;
    return;
  }

  let attempts = 0;
  let active = false;
  let cached;
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/capture") {
      return respond(res, 404, { code: "not_found" });
    }
    if (cached) return respond(res, 200, cached, "hit");
    if (attempts > 0) {
      res.setHeader("retry-after", "120");
      return respond(res, 429, { code: active ? "capture_in_progress" : "capture_budget_exhausted" });
    }
    attempts += 1;
    active = true;
    try {
      const { stdout } = await exec(process.execPath,
        ["stage1/capture.cjs", venue, "3", "native", "mpctls", "hosted"],
        { timeout: 110_000, maxBuffer: 1024 * 1024,
          env: { ...process.env, PRIMUS_APP_ID, PRIMUS_APP_SECRET } });
      const line = stdout.split("\n").find((entry) => entry.startsWith('{"venue":'));
      const summary = JSON.parse(line);
      assert.equal(summary.venue, venue);
      assert.equal(summary.sdkVerified, true);
      cached = summary;
      respond(res, 200, cached, "miss");
    } catch (error) {
      const diagnostic = error.stderr?.split("\n").find((entry) => entry.startsWith('{"kind":"proof-failed"'));
      let code = "hosted_capture_failed";
      try {
        const providerCode = JSON.parse(diagnostic).code;
        if (/^-?\d{1,10}(?::\d{1,6})?$/.test(providerCode)) code = providerCode;
      } catch {}
      respond(res, 502, { code });
    } finally {
      active = false;
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = `http://127.0.0.1:${server.address().port}/capture`;
    const capture = () => fetch(url, { method: "POST", signal: AbortSignal.timeout(115_000) });
    const pair = await Promise.all([capture(), capture()]);
    const limit = pair.find((result) => result.status === 429);
    const nonLimited = pair.find((result) => result.status !== 429);
    assert(limit && nonLimited, "The concurrency guard did not reject one request.");
    await limit.body.cancel();
    const result = await nonLimited.json();
    if (nonLimited.status !== 200) {
      console.log(JSON.stringify({ kind: "hosted-capture-failed", statuses, attempts, error: result.code }));
      process.exitCode = 1;
      return;
    }
    assert.equal(nonLimited.headers.get("x-routewitness-proof-cache"), "miss");
    const repeat = await capture();
    assert.equal(repeat.status, 200);
    assert.equal(repeat.headers.get("x-routewitness-proof-cache"), "hit");
    assert.deepEqual(await repeat.json(), result);
    assert.equal(attempts, 1);
    console.log(JSON.stringify({
      kind: "hosted-capture",
      statuses,
      attempts,
      concurrentRequestStatus: limit.status,
      replayCacheHit: true,
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      ...result,
    }));
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

void smoke().catch(() => {
  console.error("Hosted proof test did not complete.");
  process.exitCode = 1;
});
