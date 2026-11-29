import test from "node:test";
import assert from "node:assert/strict";
import { VaultAuth, VERSION } from "./vault-auth.js";

const base = "https://example.supabase.co/functions/v1/api";

test("exports a version and rejects unsafe configuration", () => {
  assert.equal(VERSION, "1.0.0");
  assert.throws(() => new VaultAuth({ baseUrl: "http://example.com/api", apiKey: "gt_live_x", hwid: "h" }), /HTTPS/);
  assert.throws(() => new VaultAuth({ baseUrl: base, apiKey: "bad", hwid: "h" }), /gt_live_/);
  assert.throws(() => new VaultAuth({ baseUrl: base, apiKey: "gt_live_x", hwid: "" }), /hwid/);
});

test("activate sends the expected request and normalizes the license", async () => {
  let seen;
  const auth = new VaultAuth({
    baseUrl: base,
    apiKey: "gt_live_test",
    hwid: "machine-1",
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({
        ok: true,
        license: { plan: "pro", email: "buyer@example.com", max_activations: 2, expires_at: "2027-01-01T00:00:00Z" },
        activation: { hwid: "machine-1", created_at: "now" },
        rate: { limit: 120, used: 1, reset_at: "later" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const result = await auth.activate("GT-TEST");
  assert.equal(result.ok, true);
  assert.equal(result.license.plan, "pro");
  assert.equal(result.license.maxActivations, 2);
  assert.equal(result.license.expiresAt, "2027-01-01T00:00:00Z");
  assert.equal(seen.url, `${base}/license/activate`);
  assert.equal(seen.init.headers.authorization, "Bearer gt_live_test");
  assert.equal(seen.init.headers["x-vault-sdk"], "js/1.0.0");
  assert.deepEqual(JSON.parse(seen.init.body), { key: "GT-TEST", hwid: "machine-1" });
});

test("error responses preserve status, code and retry-after", async () => {
  const auth = new VaultAuth({
    baseUrl: base,
    apiKey: "gt_live_test",
    hwid: "machine-1",
    fetchImpl: async () => new Response(JSON.stringify({ ok: false, error: "rate_limited" }), {
      status: 429,
      headers: { "retry-after": "60", "content-type": "application/json" },
    }),
  });
  const result = await auth.validate("GT-TEST");
  assert.equal(result.ok, false);
  assert.equal(result.status, 429);
  assert.equal(result.error, "rate_limited");
  assert.equal(result.retryAfter, "60");
});

test("network failures fail closed", async () => {
  const auth = new VaultAuth({
    baseUrl: base,
    apiKey: "gt_live_test",
    hwid: "machine-1",
    fetchImpl: async () => { throw new Error("offline"); },
  });
  const result = await auth.deactivate("GT-TEST");
  assert.equal(result.ok, false);
  assert.equal(result.error, "network_error");
});

test("missing license is rejected locally", async () => {
  const auth = new VaultAuth({ baseUrl: base, apiKey: "gt_live_test", hwid: "machine-1" });
  const result = await auth.activate("");
  assert.equal(result.error, "missing_license");
});
