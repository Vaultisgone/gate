// Gate API — session validation, license activation, HWID binding, blocks, rate limits.
// Auth: Authorization: Bearer gt_live_… (or x-api-key).

import { createClient } from "npm:@supabase/supabase-js@2";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, content-type, x-vault-sdk",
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
  const { data, error } = await admin
    .from("api_keys")
    .select("id,owner,app_id,name,prefix,rate_limit_per_min")
    .eq("hash", hash)
    .maybeSingle();

  if (error) throw error;
  return (data as KeyRow) ?? null;
}

// Service-role queries bypass RLS, so mirror the current-member policy explicitly.
async function ownerAllowed(owner: string) {
  const { data, error } = await admin.auth.admin.getUserById(owner);
  if (error) throw error;
  const user = data.user;
  if (!user?.email || !user.email_confirmed_at) return false;

  // Escape SQL LIKE wildcards; still compare returned values exactly because
  // PostgREST may interpret '*' as a wildcard too.
  const pattern = user.email.replace(/[\\%_]/g, "\\$&");
  const { data: matches, error: lookupError } = await admin
    .from("allowed_emails").select("email").ilike("email", pattern);
  if (lookupError || !Array.isArray(matches)) throw lookupError ?? new Error("invalid allowlist response");
  return matches.some((row) => row.email.toLowerCase() === user.email!.toLowerCase());
}

async function ownedApp(key: KeyRow) {
  if (!key.app_id) return { name: null };
  const { data, error } = await admin.from("apps").select("name")
    .eq("id", key.app_id).eq("owner", key.owner).maybeSingle();
  if (error) throw error;
  return data;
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
  const { data, error } = await admin.rpc("bump_rate", {
    p_key: key.id,
    p_limit: key.rate_limit_per_min ?? 120,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || typeof row?.allowed !== "boolean" || !Number.isInteger(row.used) || typeof row.reset_at !== "string") {
    throw error ?? new Error("invalid rate response");
  }
  return {
    allowed: row.allowed,
    limit: key.rate_limit_per_min ?? 120,
    used: row?.used ?? 0,
    reset_at: row?.reset_at ?? null,
  };
}

function clientIp(req: Request): string | null {
  const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const raw = forwarded || (req.headers.get("x-real-ip") ?? "").trim();
  if (!raw || raw.length > 64) return null;
  const ipv4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
  const ipv6 = /^[0-9a-f:]+$/i;
  return ipv4.test(raw) || (ipv6.test(raw) && raw.includes(":")) ? raw : null;
}

async function findBlock(appId: string | null, userId?: string | null, hwid?: string | null, ip?: string | null) {
  if (!appId) return null;
  for (const [field, value] of [["user_id", userId], ["hwid", hwid], ["ip", ip]] as const) {
    if (!value) continue;
    const { data, error } = await admin.from("blocks").select("reason")
      .eq("app_id", appId).eq(field, value).limit(1);
    if (error || !Array.isArray(data)) throw error ?? new Error("invalid block response");
    if (data.length) return { ...data[0], kind: field };
  }
  return null;
}

type License = {
  id: string;
  owner: string;
  app_id: string | null;
  email: string;
  plan: string;
  key: string;
  status: string;
  max_activations: number;
  expires_at: string | null;
};

// A license is scoped to its product when both sides have an app. Legacy
// licenses with no app_id remain usable by their owner's keys.
async function findLicense(key: string, owner: string, appId: string | null) {
  const { data, error } = await admin
    .from("licenses")
    .select("id,owner,app_id,email,plan,key,status,max_activations,expires_at")
    .eq("key", key)
    .eq("owner", owner)
    .maybeSingle();
  if (error) throw error;
  const license = (data as License) ?? null;
  if (!license) return null;
  if (appId && license.app_id && license.app_id !== appId) return null;
  return license;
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
 try {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  const marker = url.pathname.indexOf("/api");
  const path = (marker >= 0 ? url.pathname.slice(marker + 4) : url.pathname).replace(/\/+$/, "") || "/";

  if (path === "/health") {
    return json(200, { ok: true, service: "gate-api", time: new Date().toISOString() });
  }

  const key = await keyFromRequest(req);
  if (!key) return json(401, { ok: false, error: "invalid_api_key" });
  if (!await ownerAllowed(key.owner)) return json(401, { ok: false, error: "invalid_api_key" });
  const app = await ownedApp(key);
  if (!app) return json(401, { ok: false, error: "invalid_api_key" });

  const ip = clientIp(req);
  const sdk = (req.headers.get("x-vault-sdk") ?? "").slice(0, 40);
  const rate = await bumpRate(key);
  const meta = (status: number, extra: Record<string, unknown> = {}) =>
    logEvent(key.owner, { endpoint: path, status, app_id: key.app_id, key_id: key.id, ip, sdk, ...extra });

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

    const block = await findBlock(key.app_id, data.user.id, hwid, ip);
    if (block) {
      meta(403, { user_id: data.user.id, block: block.kind });
      return json(403, {
        ok: false,
        error: block.kind === "ip" ? "ip_blocked" : "blocked",
        reason: block.reason ?? null,
      });
    }

    meta(200, { user_id: data.user.id });
    return json(200, {
      ok: true,
      app: { id: key.app_id, name: app.name },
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

    const lic = await findLicense(licenseKey, key.owner, key.app_id);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const invalid = licenseError(lic);
    if (invalid) {
      meta(invalid.status);
      return json(invalid.status, { ok: false, error: invalid.error });
    }

    const block = await findBlock(key.app_id, null, hwid, ip);
    if (block) {
      // license_activations live under licenses, so a block is app-wide by hwid
      const blockError = block.kind === "ip" ? "ip_blocked" : block.kind === "user_id" ? "user_blocked" : "hwid_blocked";
      meta(403, { hwid, block: block.kind });
      return json(403, { ok: false, error: blockError, reason: block.reason ?? null });
    }

    const { data: activation, error: activationError } = await admin.rpc("activate_license_atomic", {
      p_license_id: lic.id, p_owner: key.owner, p_hwid: hwid,
    });
    if (activationError || !activation || typeof activation !== "object" || Array.isArray(activation)) {
      throw activationError ?? new Error("invalid activation response");
    }
    if (activation.result === "license_not_found" || activation.result === "license_revoked" || activation.result === "license_expired") {
      const status = activation.result === "license_not_found" ? 404 : activation.result === "license_revoked" ? 403 : 410;
      meta(status);
      return json(status, { ok: false, error: activation.result });
    }
    if (activation.result === "activation_limit_reached") {
      if (!Number.isSafeInteger(activation.activations) || activation.activations < 0 ||
          !Number.isSafeInteger(activation.max_activations) || activation.max_activations < 0 ||
          activation.activations < activation.max_activations) throw new Error("invalid activation limit response");
      meta(409, { license_id: lic.id });
      return json(409, {
        ok: false,
        error: "activation_limit_reached",
        activations: activation.activations,
        max_activations: activation.max_activations,
      });
    }
    if ((activation.result !== "created" && activation.result !== "refreshed") ||
        typeof activation.created_at !== "string" || !activation.created_at ||
        !Number.isSafeInteger(activation.max_activations) || activation.max_activations < 0 ||
        (activation.expires_at !== null && typeof activation.expires_at !== "string")) {
      throw new Error("invalid activation response");
    }
    const refreshed = activation.result === "refreshed";
    if (ip) {
      await admin.from("license_activations").update({ last_ip: ip }).eq("license_id", lic.id).eq("hwid", hwid);
    }
    meta(200, { license_id: lic.id, ...(refreshed ? { refreshed: true } : {}) });
    return json(200, {
      ok: true,
      license: { ...licenseView(lic), max_activations: activation.max_activations, expires_at: activation.expires_at },
      activation: { hwid, created_at: activation.created_at, ...(refreshed ? { refreshed: true } : {}) },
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

    const lic = await findLicense(licenseKey, key.owner, key.app_id);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const invalid = licenseError(lic);
    if (invalid) {
      meta(invalid.status);
      return json(invalid.status, { ok: false, error: invalid.error });
    }

    const block = await findBlock(key.app_id, null, hwid, ip);
    if (block) {
      const blockError = block.kind === "ip" ? "ip_blocked" : block.kind === "user_id" ? "user_blocked" : "hwid_blocked";
      meta(403, { hwid, block: block.kind });
      return json(403, { ok: false, error: blockError, reason: block.reason ?? null });
    }

    const { data: activation, error: activationError } = await admin
      .from("license_activations")
      .select("id,created_at")
      .eq("license_id", lic.id)
      .eq("hwid", hwid)
      .maybeSingle();
    if (activationError) throw activationError;

    if (!activation) {
      meta(403, { license_id: lic.id });
      return json(403, { ok: false, error: "not_activated" });
    }

    await Promise.all([
      admin.from("license_activations").update({
        last_seen: new Date().toISOString(),
        ...(ip ? { last_ip: ip } : {}),
      }).eq("id", activation.id).eq("license_id", lic.id),
      admin.from("licenses").update({ last_validated_at: new Date().toISOString() }).eq("id", lic.id).eq("owner", key.owner),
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

    const lic = await findLicense(licenseKey, key.owner, key.app_id);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    const { count, error: deleteError } = await admin
      .from("license_activations")
      .delete({ count: "exact" })
      .eq("license_id", lic.id)
      .eq("hwid", hwid);
    if (deleteError || count === null) throw deleteError ?? new Error("invalid deactivation count");

    meta(200, { license_id: lic.id });
    return json(200, { ok: true, removed: count ?? 0, rate: rateBlock });
  }

  /* ---------- license reset ---------- */

  if (path === "/license/reset") {
    const licenseKey = String(body.key ?? "").trim();
    if (!licenseKey) {
      meta(400);
      return json(400, { ok: false, error: "missing_license_key" });
    }
    if (licenseKey.length > 200) {
      meta(400);
      return json(400, { ok: false, error: "invalid_license_key" });
    }

    const hasHwid = Object.prototype.hasOwnProperty.call(body, "hwid");
    const hwid = hasHwid ? String(body.hwid ?? "").trim() : null;
    if (hasHwid && (!hwid || hwid.length > 200)) {
      meta(400);
      return json(400, { ok: false, error: "invalid_hwid" });
    }

    const lic = await findLicense(licenseKey, key.owner, key.app_id);
    if (!lic) {
      meta(404);
      return json(404, { ok: false, error: "license_not_found" });
    }

    let reset = admin.from("license_activations").delete({ count: "exact" }).eq("license_id", lic.id);
    if (hwid) reset = reset.eq("hwid", hwid);
    const { count, error: resetError } = await reset;
    if (resetError || count === null) throw resetError ?? new Error("invalid reset count");

    meta(200, { license_id: lic.id, removed: count, scope: hwid ? "device" : "all" });
    return json(200, {
      ok: true,
      license: licenseView(lic),
      removed: count,
      scope: hwid ? "device" : "all",
      ...(hwid ? { hwid } : {}),
      rate: rateBlock,
    });
  }

  meta(404);
  return json(404, { ok: false, error: "not_found", path });
 } catch (_error) {
   return json(503, { ok: false, error: "service_unavailable" });
 }
});
