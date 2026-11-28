// Discord sign-in proof + private access code, bound to the current Supabase session.
// No secret, code, provider token, or JWT is logged.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_BASE = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SHARED_CODE = Deno.env.get("GATE_SHARED_CODE") ?? "";
const GENERATION = Number(Deno.env.get("GATE_GENERATION") ?? "0");
const ORIGINS = (Deno.env.get("GATE_ORIGINS") ?? "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);

const anon = createClient(URL_BASE, ANON_KEY, { auth: { persistSession: false } });
const admin = createClient(URL_BASE, SERVICE_KEY, { auth: { persistSession: false } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NONCE = /^[A-Za-z0-9_-]{43}$/;
const now = () => Math.floor(Date.now() / 1000);

function cors(origin: string): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function json(status: number, body: unknown, origin?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(origin ? cors(origin) : {}),
    },
  });
}

function payloadOf(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (part.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function equalDigest(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  if (!ORIGINS.includes(origin)) return json(403, { ok: false });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json(405, { ok: false }, origin);

  try {
    if (!URL_BASE || !ANON_KEY || !SERVICE_KEY || !NONCE.test(SHARED_CODE) ||
        !Number.isSafeInteger(GENERATION) || GENERATION < 1 || !ORIGINS.length) {
      return json(503, { ok: false }, origin);
    }

    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token || token.length > 8192) return json(401, { ok: false }, origin);

    // Let the Auth server verify the JWT signature and expiration.
    const { data: authData, error: authError } = await anon.auth.getUser(token);
    if (authError || !authData.user) return json(401, { ok: false }, origin);

    const payload = payloadOf(token);
    const audience = Array.isArray(payload?.aud) ? payload.aud : [payload?.aud];
    if (!payload || typeof payload.sub !== "string" || !UUID.test(payload.sub) ||
        typeof payload.session_id !== "string" || !UUID.test(payload.session_id) ||
        payload.sub !== authData.user.id || payload.iss !== `${URL_BASE}/auth/v1` ||
        !audience.includes("authenticated") || payload.role !== "authenticated" ||
        payload.is_anonymous === true || typeof payload.exp !== "number" || payload.exp <= now()) {
      return json(401, { ok: false }, origin);
    }

    const raw = await req.text();
    if (raw.length > 4096) return json(413, { ok: false }, origin);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { ok: false }, origin);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { ok: false }, origin);

    const providerToken = typeof body.provider_token === "string" ? body.provider_token.trim() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!providerToken || providerToken.length > 2048 || !code || code.length > 256) {
      return json(400, { ok: false }, origin);
    }

    const user = authData.user.id;
    const session = payload.session_id;

    // Count every attempt before contacting Discord or comparing the code.
    const { data: allowed, error: rateError } = await admin.rpc("discord_gate_attempt", { p_user: user });
    if (rateError) return json(503, { ok: false }, origin);
    if (allowed !== true) return json(429, { ok: false }, origin);

    const meResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { authorization: `Bearer ${providerToken}` },
      redirect: "error",
    });
    if (!meResponse.ok) return json(403, { ok: false }, origin);
    const me = await meResponse.json();
    if (!me || typeof me.id !== "string" || !/^[0-9]{1,20}$/.test(me.id)) {
      return json(403, { ok: false }, origin);
    }

    const { data: proved, error: proveError } = await admin.rpc("discord_gate_prove", {
      p_user: user,
      p_session: session,
      p_discord: me.id,
    });
    if (proveError) return json(503, { ok: false }, origin);
    if (proved !== true) return json(403, { ok: false }, origin);

    const supplied = await digest(code);
    const expected = await digest(SHARED_CODE);
    if (!equalDigest(supplied, expected)) return json(403, { ok: false }, origin);

    const { data: granted, error: grantError } = await admin.rpc("discord_gate_grant", {
      p_user: user,
      p_session: session,
      p_generation: GENERATION,
    });
    if (grantError) return json(503, { ok: false }, origin);
    if (granted !== true) return json(403, { ok: false }, origin);

    return json(200, { ok: true, authorized: true }, origin);
  } catch {
    return json(503, { ok: false }, origin);
  }
});
