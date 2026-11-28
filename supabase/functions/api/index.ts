// Gate API — session validation, license activation, HWID binding, blocks, rate limits.
// Auth: Authorization: Bearer gt_live_… (or x-api-key).

import { createClient } from "npm:@supabase/supabase-js@2";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors, ...extra },
  });

const env = (name: string) => Deno.env.get(name) ?? "";

const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});
const anon = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
  auth: { persistSession: false },
});

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type KeyRow = {
  id: string;
  owner: string;
  app_id: string | null;
  name: string;
  prefix: string;
  rate_limit_per_min: number;
};

async function keyFromRequest(req: Request): Promise<KeyRow | null> {
  const auth = req.headers.get("authorization") ?? "";
  const header = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : (req.headers.get("x-api-key") ?? "").trim();
  if (!header.startsWith("gt_live_")) return null;

  const hash = await sha256(header);
  const { data } = await admin
    .from("api_keys")
    .select("id,owner,app_id,name,prefix,rate_limit_per_min")
    .eq("hash", hash)
    .maybeSingle();

  return (data as KeyRow) ?? null;
}

function logEvent(owner: string, meta: Record<string, unknown>) {
  admin
    .from("events")
    .insert({ owner, type: "request", meta })
    .then(() => {})
    .catch(() => {});
}

function touchKey(id: string) {
  admin
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", id)
    .then(() => {})
    .catch(() => {});
}

async function bumpRate(key: KeyRow) {
  const { data } = await admin.rpc("bump_rate", {
    p_key: key.id,
    p_limit: key.rate_limit_per_min ?? 120,
  });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    allowed: row?.allowed !== false,
    limit: key.rate_limit_per_min ?? 120,
    used: row?.used ?? 0,
    reset_at: row?.reset_at ?? null,
  };
}

async function appName(appId: string | null) {
  if (!appId) return null;
  const { data } = await admin.from("apps").select("name").eq("id", appId).maybeSingle();
  return data?.name ?? null;
}

async function findBlock(appId: string | null, userId?: string | null, hwid?: string | null) {
  if (!appId) return null;
  const { data } = await admin.from("blocks").select("user_id,hwid,reason").eq("app_id", appId);
  return (
    (data ?? []).find(
      (b) => (b.user_id && userId && b.user_id === userId) || (b.hwid && hwid && b.hwid === hwid)
    ) ?? null
  );
}

type License = {
  id: string;
  owner: string;
  email: string;
  plan: string;
  key: string;
  status: string;
  max_activations: number;
  expires_at: string | null;
};

async function findLicense(key: string) {
  const { data } = await admin
    .from("licenses")
    .select("id,owner,email,plan,key,status,max_activations,expires_at")
    .eq("key", key)
    .maybeSingle();
  return (data as License) ?? null;
}

const licenseError = (lic: License) => {
  if (lic.status !== "active") return { status: 403, error: "license_revoked" };
  if (lic.expires_at && new Date(lic.expires_at) < new Date()) return { status: 410, error: "license_expired" };
  return null;
};

const licenseView = (lic: License) => ({
  plan: lic.plan,
  email: lic.email,
  max_activations: lic.max_activations,
  expires_at: lic.expires_at,
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  const marker = url.pathname.indexOf("/api");
  const path = (marker >= 0 ? url.pathname.slice(marker + 4) : url.pathname).replace(/\/+$/, "") || "/";

  if (path === "/health") {
    return json(200, { ok: true, service: "gate-api", time: new Date().toISOString() });
  }

  const key = await keyFromRequest(req);
  if (!key) return json(401, { ok: false, error: "invalid_api_key" });

  const rate = await bumpRate(key);
  const meta = (status: number, extra: Record<string, unknown> = {}) =>
    logEvent(key.owner, { endpoint: path, status, app_id: key.app_id, key_id: key.id, ...extra });

  if (!rate.allowed) {
    meta(429);
    return json(
      429,
      { ok: false, error: "rate_limited", limit: rate.limit, reset_at: rate.reset_at },
      { "retry-after": "60" }
    );
  }
  touchKey(key.id);

  const rateBlock = { limit: rate.limit, used: rate.used, reset_at: rate.reset_at };
  const body: Record<string, unknown> = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  /* ---------- session validate ---------- */

  if (path === "/session/validate") {
    const token = String(body.access_token ?? "").trim();
    const hwid = body.hwid ? String(body.hwid).slice(0, 200) : null;
    if (!token) {
      meta(400);
      return json(400, { ok: false, error: "missing_access_token" });
    }

    const { data, error } = await anon.auth.getUser(token);
    if (error || !data.user) {
      meta(401);
      return json(401, { ok: false, error: "invalid_session" });
    }

    const block = await findBlock(key.app_id, data.user.id, hwid);
    if (block) {
      meta(403, { user_id: data.user.id });
      return json(403, { ok: false, error: "blocked", reason: block.reason ?? null });
    }

    meta(200, { user_id: data.user.id });
    return json(200, {
      ok: true,
      app: { id: key.app_id, name: await appName(key.app_id) },
      user: { id: data.user.id, email: data.user.email ?? null },
      session: { validated_at: new Date().toISOString(), hwid },
      rate: rateBlock,
    });
  }

  /* ---------- license activate ---------- */

  if (path === "/license/activate") {
    const licenseKey = String(body.key ?? "").trim();
    const hwid = String(body.hwid ?? "").trim().slice(0, 200);
    if (!licenseKey || !hwid) {
      meta(400);
      return json(400, { ok: false, error: "missing_key_or_hwid" });
    }

    const lic = await findLicense(licenseKey);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const invalid = licenseError(lic);
    if (invalid) {
      meta(invalid.status);
      return json(invalid.status, { ok: false, error: invalid.error });
    }

    const block = await findBlock(key.app_id, null, hwid);
    if (block) {
      // license_activations live under licenses, so a block is app-wide by hwid
      meta(403, { hwid });
      return json(403, { ok: false, error: "hwid_blocked", reason: block.reason ?? null });
    }

    const { data: existing } = await admin
      .from("license_activations")
      .select("id,created_at")
      .eq("license_id", lic.id)
      .eq("hwid", hwid)
      .maybeSingle();

    if (existing) {
      await admin.from("license_activations").update({ last_seen: new Date().toISOString() }).eq("id", existing.id);
      meta(200, { license_id: lic.id, refreshed: true });
      return json(200, {
        ok: true,
        license: licenseView(lic),
        activation: { hwid, created_at: existing.created_at, refreshed: true },
        rate: rateBlock,
      });
    }

    const { count } = await admin
      .from("license_activations")
      .select("id", { count: "exact", head: true })
      .eq("license_id", lic.id);

    if ((count ?? 0) >= lic.max_activations) {
      meta(409, { license_id: lic.id });
      return json(409, {
        ok: false,
        error: "activation_limit_reached",
        activations: count ?? 0,
        max_activations: lic.max_activations,
      });
    }

    const { data: created, error: insertError } = await admin
      .from("license_activations")
      .insert({ license_id: lic.id, hwid })
      .select("created_at")
      .single();

    if (insertError) {
      meta(500);
      return json(500, { ok: false, error: "activation_failed", detail: insertError.message });
    }

    await admin.from("licenses").update({ last_validated_at: new Date().toISOString() }).eq("id", lic.id);
    meta(200, { license_id: lic.id });
    return json(200, {
      ok: true,
      license: licenseView(lic),
      activation: { hwid, created_at: created.created_at },
      rate: rateBlock,
    });
  }

  /* ---------- license validate ---------- */

  if (path === "/license/validate") {
    const licenseKey = String(body.key ?? "").trim();
    const hwid = String(body.hwid ?? "").trim().slice(0, 200);
    if (!licenseKey || !hwid) {
      meta(400);
      return json(400, { ok: false, error: "missing_key_or_hwid" });
    }

    const lic = await findLicense(licenseKey);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const invalid = licenseError(lic);
    if (invalid) {
      meta(invalid.status);
      return json(invalid.status, { ok: false, error: invalid.error });
    }

    const block = await findBlock(key.app_id, null, hwid);
    if (block) {
      meta(403, { hwid });
      return json(403, { ok: false, error: "hwid_blocked", reason: block.reason ?? null });
    }

    const { data: activation } = await admin
      .from("license_activations")
      .select("id,created_at")
      .eq("license_id", lic.id)
      .eq("hwid", hwid)
      .maybeSingle();

    if (!activation) {
      meta(403, { license_id: lic.id });
      return json(403, { ok: false, error: "not_activated" });
    }

    await Promise.all([
      admin.from("license_activations").update({ last_seen: new Date().toISOString() }).eq("id", activation.id),
      admin.from("licenses").update({ last_validated_at: new Date().toISOString() }).eq("id", lic.id),
    ]);

    meta(200, { license_id: lic.id });
    return json(200, {
      ok: true,
      license: licenseView(lic),
      activation: { hwid, created_at: activation.created_at },
      rate: rateBlock,
    });
  }

  /* ---------- license deactivate ---------- */

  if (path === "/license/deactivate") {
    const licenseKey = String(body.key ?? "").trim();
    const hwid = String(body.hwid ?? "").trim().slice(0, 200);
    if (!licenseKey || !hwid) {
      meta(400);
      return json(400, { ok: false, error: "missing_key_or_hwid" });
    }

    const lic = await findLicense(licenseKey);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const { count } = await admin
      .from("license_activations")
      .delete({ count: "exact" })
      .eq("license_id", lic.id)
      .eq("hwid", hwid);

    meta(200, { license_id: lic.id });
    return json(200, { ok: true, removed: count ?? 0, rate: rateBlock });
  }

  meta(404);
  return json(404, { ok: false, error: "not_found", path });
});
