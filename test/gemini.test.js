import assert from "node:assert/strict";
import test from "node:test";
import { generate } from "../modules/assistant/gemini.js";

test("Gemini recovers after temporary errors with exponential backoff", async () => {
  const delays = [];
  const statuses = [503, 502, 200];
  const result = await generate("test", { body: "same query" }, async (_, options) => {
    assert.equal(options.body, "same query");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ ok: true }, { status: statuses.shift() });
  }, ms => delays.push(ms));
  assert.equal(result.ok, true);
  assert.equal(delays.length, 2);
  assert.ok(delays[0] >= 500 && delays[0] < 750);
  assert.ok(delays[1] >= 1000 && delays[1] < 1250);
});

test("Gemini respects Retry-After and caps attempts on timeout or network failure", async () => {
  const delays = [];
  let calls = 0;
  await assert.rejects(generate("test", {}, async () => {
    calls++;
    if (calls === 1) return new Response(null, { status: 429, headers: { "Retry-After": "2" } });
    if (calls === 2) throw new DOMException("timeout", "TimeoutError");
    throw new TypeError("fetch failed", { cause: new Error("connection reset") });
  }, ms => delays.push(ms)), /fetch failed/);
  assert.equal(calls, 3);
  assert.equal(delays.length, 2);
  assert.equal(delays[0], 2000);
});

test("Gemini skips retries for permanent errors and delays beyond the deadline", async () => {
  for (const status of [400, 401, 403, 404, 429]) {
    const headers = status === 429 ? { "Retry-After": "60" } : {};
    await assert.rejects(generate("test", {}, async () => new Response(null, { status, headers }),
      () => assert.fail("unexpected retry")), new RegExp(String(status)));
  }
});
