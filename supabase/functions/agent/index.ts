// Vault agent API — delegated dev access for CLI and AI agents.
// Auth: Authorization: Bearer vt_agent_… (created from the gated console).
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (name: string) => Deno.env.get(name) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function makeLicenseKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `GT-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

type TokenRow = {
  id: string;
  owner: string;
  name: string;
  prefix: string;
  scopes: string[];
  expires_at: string | null;
  revoked_at: string | null;
};

async function tokenFromRequest(req: Request): Promise<TokenRow | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token.startsWith("vt_agent_")) return null;
  const { data, error } = await admin
    .from("agent_tokens")
    .select("id,owner,name,prefix,scopes,expires_at,revoked_at")
    .eq("hash", await sha256(token))
    .maybeSingle();
  if (error) throw error;
  return (data as TokenRow) ?? null;
}

async function ownerAllowed(owner: string) {
  const { data, error } = await admin.auth.admin.getUserById(owner);
  if (error) throw error;
  const user = data.user;
  if (!user?.email || !user.email_confirmed_at) return false;
  const pattern = user.email.replace(/[\\%_]/g, "\\$&");
  const { data: matches, error: lookupError } = await admin
    .from("allowed_emails").select("email").ilike("email", pattern);
  if (lookupError || !Array.isArray(matches)) throw lookupError ?? new Error("invalid allowlist response");
  return matches.some((row) => row.email.toLowerCase() === user.email!.toLowerCase());
}

async function ownedApp(id: string, owner: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await admin.from("apps").select("id,name,created_at")
    .eq("id", id).eq("owner", owner).maybeSingle();
  if (error) throw error;
  return data;
}

async function ownedLicense(id: string, owner: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await admin.from("licenses")
    .select("id,app_id,email,plan,key,status,max_activations,expires_at,last_validated_at,created_at")
    .eq("id", id).eq("owner", owner).maybeSingle();
  if (error) throw error;
  return data;
}

Deno.serve(async (req) => {
  try {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

    const url = new URL(req.url);
    const marker = url.pathname.indexOf("/agent");
    const path = (marker >= 0 ? url.pathname.slice(marker + 6) : url.pathname).replace(/\/+$/, "") || "/";

    if (path === "/sdk") {
      const base = (env("PUBLIC_SITE_URL") || "https://vault-studio-tau.vercel.app").replace(/\/+$/, "");
      return json(200, {
        ok: true,
        version: "1.0.0",
        bundle: `${base}/sdk/downloads/vault-sdk-1.0.0.zip`,
        files: {
          javascript: `${base}/sdk/javascript/vault-auth.js`,
          python: `${base}/sdk/python/vault_auth.py`,
          csharp: `${base}/sdk/csharp/VaultAuth.cs`,
          cpp: `${base}/sdk/cpp/vault_sdk.hpp`,
        },
        install: `${base}/sdk/install.md`,
      });
    }

    const token = await tokenFromRequest(req);
    if (!token) return json(401, { ok: false, error: "invalid_agent_token" });
    if (token.revoked_at || (token.expires_at && new Date(token.expires_at) <= new Date())) {
      return json(401, { ok: false, error: "agent_token_expired" });
    }
    if (!Array.isArray(token.scopes)) return json(403, { ok: false, error: "missing_scope" });
    if (!await ownerAllowed(token.owner)) return json(403, { ok: false, error: "owner_not_allowed" });

    const body: Record<string, unknown> = req.method === "GET" ? {} : await req.json().catch(() => ({}));
    const scope = (name: string) => token.scopes.includes(name);
    const finish = (status: number, payload: unknown, extra: Record<string, unknown> = {}) => {
      admin.from("events").insert({
        owner: token.owner,
        type: "request",
        meta: { agent: true, token_id: token.id, method: req.method, action: path, status, ...extra },
      }).then(() => {}, () => {});
      return json(status, payload);
    };
    admin.from("agent_tokens").update({ last_used_at: new Date().toISOString() })
      .eq("id", token.id).then(() => {}, () => {});

    /* ---------- apps ---------- */
    if (path === "/apps" && req.method === "GET") {
      if (!scope("apps:read")) return finish(403, { ok: false, error: "missing_scope" });
      const { data, error } = await admin.from("apps").select("id,name,created_at")
        .eq("owner", token.owner).order("created_at", { ascending: false });
      if (error) throw error;
      return finish(200, { ok: true, apps: data ?? [] });
    }

    if (path === "/apps" && req.method === "POST") {
      if (!scope("apps:write")) return finish(403, { ok: false, error: "missing_scope" });
      const name = String(body.name ?? "").trim().slice(0, 60);
      if (!name) return finish(400, { ok: false, error: "name_required" });
      const { data, error } = await admin.from("apps").insert({ owner: token.owner, name })
        .select("id,name,created_at").single();
      if (error) throw error;
      return finish(200, { ok: true, app: data });
    }

    /* ---------- licenses ---------- */
    if (path === "/licenses" && req.method === "GET") {
      if (!scope("licenses:read")) return finish(403, { ok: false, error: "missing_scope" });
      const appId = url.searchParams.get("app_id");
      if (appId && !await ownedApp(appId, token.owner)) return finish(404, { ok: false, error: "app_not_found" });
      let query = admin.from("licenses")
        .select("id,app_id,email,plan,key,status,max_activations,expires_at,last_validated_at,created_at")
        .eq("owner", token.owner).order("created_at", { ascending: false });
      if (appId) query = query.eq("app_id", appId);
      const { data, error } = await query;
      if (error) throw error;
      return finish(200, { ok: true, licenses: data ?? [] });
    }

    if (path === "/licenses" && req.method === "POST") {
      if (!scope("licenses:write")) return finish(403, { ok: false, error: "missing_scope" });
      const appId = String(body.app_id ?? "");
      const app = await ownedApp(appId, token.owner);
      if (!app) return finish(404, { ok: false, error: "app_not_found" });
      const email = String(body.email ?? "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
        return finish(400, { ok: false, error: "invalid_email" });
      }
      const plan = String(body.plan ?? "standard").trim().slice(0, 20) || "standard";
      const days = Number(body.days ?? 30);
      const max = Number(body.max_activations ?? 1);
      if (!Number.isInteger(days) || days < 0 || days > 3650) return finish(400, { ok: false, error: "invalid_days" });
      if (!Number.isInteger(max) || max < 1 || max > 100) return finish(400, { ok: false, error: "invalid_max_activations" });
      const expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;

      let lastError: unknown = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const key = makeLicenseKey();
        const { data, error } = await admin.from("licenses").insert({
          owner: token.owner, app_id: appId, email, plan, key,
          max_activations: max, expires_at: expiresAt,
        }).select("id,app_id,email,plan,key,status,max_activations,expires_at,created_at").single();
        if (!error) return finish(200, { ok: true, license: data });
        lastError = error;
        if ((error as { code?: string }).code !== "23505") break;
      }
      throw lastError ?? new Error("could not create license");
    }

    if ((path === "/licenses/revoke" || path === "/licenses/restore" || path === "/licenses/reset") && req.method === "POST") {
      if (!scope("licenses:write")) return finish(403, { ok: false, error: "missing_scope" });
      const id = String(body.id ?? "");
      const license = await ownedLicense(id, token.owner);
      if (!license) return finish(404, { ok: false, error: "license_not_found" });

      if (path === "/licenses/reset") {
        const hwid = body.hwid ? String(body.hwid).trim().slice(0, 200) : null;
        if (body.hwid !== undefined && (!hwid || hwid.length > 200)) return finish(400, { ok: false, error: "invalid_hwid" });
        let q = admin.from("license_activations").delete({ count: "exact" }).eq("license_id", id);
        if (hwid) q = q.eq("hwid", hwid);
        const { count, error } = await q;
        if (error || count === null) throw error ?? new Error("invalid reset count");
        return finish(200, { ok: true, removed: count, scope: hwid ? "device" : "all" });
      }

      const status = path === "/licenses/revoke" ? "revoked" : "active";
      const { data, error } = await admin.from("licenses").update({ status }).eq("id", id)
        .eq("owner", token.owner).select("id,status").single();
      if (error) throw error;
      return finish(200, { ok: true, license: data });
    }

    /* ---------- blocks ---------- */
    if (path === "/blocks" && req.method === "GET") {
      if (!scope("blocks:read")) return finish(403, { ok: false, error: "missing_scope" });
      const appId = url.searchParams.get("app_id");
      if (appId && !await ownedApp(appId, token.owner)) return finish(404, { ok: false, error: "app_not_found" });
      let query = admin.from("blocks")
        .select("id,app_id,user_id,hwid,ip,reason,created_at")
        .order("created_at", { ascending: false });
      if (appId) {
        query = query.eq("app_id", appId);
      } else {
        const { data: apps, error: appError } = await admin.from("apps").select("id").eq("owner", token.owner);
        if (appError) throw appError;
        const ids = (apps ?? []).map((a) => a.id);
        if (!ids.length) return finish(200, { ok: true, blocks: [] });
        query = query.in("app_id", ids);
      }
      const { data, error } = await query;
      if (error) throw error;
      return finish(200, { ok: true, blocks: data ?? [] });
    }

    if (path === "/blocks" && req.method === "POST") {
      if (!scope("blocks:write")) return finish(403, { ok: false, error: "missing_scope" });
      const appId = String(body.app_id ?? "");
      if (!await ownedApp(appId, token.owner)) return finish(404, { ok: false, error: "app_not_found" });
      const hwid = body.hwid ? String(body.hwid).trim().slice(0, 200) : null;
      const ip = body.ip ? String(body.ip).trim().slice(0, 64) : null;
      const userId = body.user_id ? String(body.user_id).trim() : null;
      const reason = String(body.reason ?? "manual block").trim().slice(0, 200) || "manual block";
      if (!hwid && !ip && !userId) return finish(400, { ok: false, error: "block_value_required" });
      if (userId && !UUID.test(userId)) return finish(400, { ok: false, error: "invalid_user_id" });
      const row: Record<string, unknown> = { app_id: appId, hwid, ip, user_id: userId, reason };
      const { data, error } = await admin.from("blocks").insert(row)
        .select("id,app_id,user_id,hwid,ip,reason,created_at").single();
      if (error) throw error;
      return finish(200, { ok: true, block: data });
    }

    if (path === "/blocks" && req.method === "DELETE") {
      if (!scope("blocks:write")) return finish(403, { ok: false, error: "missing_scope" });
      const id = String(body.id ?? "");
      if (!UUID.test(id)) return finish(400, { ok: false, error: "invalid_block_id" });
      const { data: block, error: findError } = await admin.from("blocks").select("id,app_id").eq("id", id).maybeSingle();
      if (findError) throw findError;
      if (!block || !await ownedApp(block.app_id, token.owner)) return finish(404, { ok: false, error: "block_not_found" });
      const { error } = await admin.from("blocks").delete().eq("id", id);
      if (error) throw error;
      return finish(200, { ok: true, removed: 1 });
    }

    return finish(404, { ok: false, error: "not_found", path });
  } catch (_error) {
    return json(503, { ok: false, error: "service_unavailable" });
  }
});
