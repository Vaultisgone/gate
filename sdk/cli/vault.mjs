#!/usr/bin/env node
// Vault agent CLI — Node 18+ · v1.0.0
// Uses a delegated vt_agent_ token created in the gated Vault console.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_API = "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/agent";
const CONFIG = path.join(os.homedir(), ".vault", "config.json");

function parseArgs(argv) {
  const flags = { _: [] };
  const json = argv.includes("--json");
  const rest = argv.filter((a) => a !== "--json");
  for (let i = 0; i < rest.length; i += 1) {
    const value = rest[i];
    if (value.startsWith("--")) {
      const key = value.slice(2);
      if (key.includes("=")) {
        const [k, v] = key.split("=");
        flags[k] = v;
      } else if (rest[i + 1] && !rest[i + 1].startsWith("--")) {
        flags[key] = rest[i + 1];
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      flags._.push(value);
    }
  }
  return { flags, json };
}

async function loadConfig() {
  try {
    return JSON.parse(await fs.readFile(CONFIG, "utf8"));
  } catch {
    return {};
  }
}

async function saveConfig(config) {
  await fs.mkdir(path.dirname(CONFIG), { recursive: true });
  await fs.writeFile(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 });
}

async function call(base, token, method, route, body) {
  const response = await fetch(`${base.replace(/\/+$/, "")}${route}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON */ }
  if (!response.ok) {
    const error = new Error(data?.error ?? `http_${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function print(value, json) {
  if (json) return console.log(JSON.stringify(value, null, 2));
  return console.log(value);
}

function table(rows) {
  if (!rows.length) return "none";
  return rows.map((r) => Object.entries(r).map(([k, v]) => `${k}: ${v ?? "-"}`).join("  ")).join("\n");
}

const help = `vault — Vault agent CLI

  vault login --token vt_agent_... [--api URL]
  vault apps list
  vault apps create <name>
  vault licenses list [--app APP_ID]
  vault licenses issue --app APP_ID --email EMAIL [--days 30] [--devices 1] [--plan standard]
  vault licenses revoke <LICENSE_ID>
  vault licenses restore <LICENSE_ID>
  vault licenses reset <LICENSE_ID> [--hwid HWID]
  vault blocks list [--app APP_ID]
  vault blocks add --app APP_ID (--hwid HWID | --ip IP | --user USER_ID) [--reason TEXT]
  vault blocks remove <BLOCK_ID>
  vault sdk pull [--dir PATH]

Global: --json
Token is stored in ~/.vault/config.json or supplied as VAULT_AGENT_TOKEN.
`;

async function main() {
  const { flags, json } = parseArgs(process.argv.slice(2));
  const [command, sub, ...rest] = flags._;
  const config = await loadConfig();
  const token = process.env.VAULT_AGENT_TOKEN || config.token || "";
  const base = flags.api || config.api || DEFAULT_API;

  if (!command || command === "help") return print(help, false);

  if (command === "login") {
    if (!flags.token || !String(flags.token).startsWith("vt_agent_")) {
      throw new Error("login needs --token vt_agent_...");
    }
    await saveConfig({ api: base, token: String(flags.token) });
    return print("token saved", json);
  }

  if (command === "sdk" && sub === "pull") {
    const info = await call(base, token, "GET", "/sdk");
    const response = await fetch(info.bundle);
    if (!response.ok) throw new Error(`download failed: ${response.status}`);
    const dir = path.resolve(flags.dir || ".");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, "vault-sdk-1.0.0.zip");
    await fs.writeFile(file, Buffer.from(await response.arrayBuffer()));
    return print({ ok: true, file, version: info.version }, json || true);
  }

  if (!token) throw new Error("not logged in; run vault login --token vt_agent_...");

  if (command === "apps" && sub === "list") {
    const result = await call(base, token, "GET", "/apps");
    return print(json ? result : table(result.apps), json);
  }
  if (command === "apps" && sub === "create") {
    if (!rest[0]) throw new Error("apps create needs a name");
    const result = await call(base, token, "POST", "/apps", { name: rest[0] });
    return print(json ? result : `created ${result.app.name} (${result.app.id})`, json);
  }

  if (command === "licenses" && sub === "list") {
    const query = flags.app ? `?app_id=${encodeURIComponent(flags.app)}` : "";
    const result = await call(base, token, "GET", `/licenses${query}`);
    return print(json ? result : table(result.licenses), json);
  }
  if (command === "licenses" && sub === "issue") {
    if (!flags.app || !flags.email) throw new Error("licenses issue needs --app and --email");
    const result = await call(base, token, "POST", "/licenses", {
      app_id: flags.app,
      email: flags.email,
      days: Number(flags.days ?? 30),
      max_activations: Number(flags.devices ?? 1),
      plan: flags.plan ?? "standard",
    });
    return print(json ? result : `issued ${result.license.key} for ${result.license.email} (${result.license.id})`, json);
  }
  if (command === "licenses" && ["revoke", "restore", "reset"].includes(sub)) {
    if (!rest[0]) throw new Error(`licenses ${sub} needs a license id`);
    const result = await call(base, token, "POST", `/licenses/${sub}`, {
      id: rest[0],
      ...(flags.hwid ? { hwid: flags.hwid } : {}),
    });
    return print(json ? result : `${sub} ok${result.removed !== undefined ? ` (${result.removed} removed)` : ""}`, json);
  }

  if (command === "blocks" && sub === "list") {
    const query = flags.app ? `?app_id=${encodeURIComponent(flags.app)}` : "";
    const result = await call(base, token, "GET", `/blocks${query}`);
    return print(json ? result : table(result.blocks), json);
  }
  if (command === "blocks" && sub === "add") {
    if (!flags.app) throw new Error("blocks add needs --app");
    const result = await call(base, token, "POST", "/blocks", {
      app_id: flags.app,
      hwid: flags.hwid,
      ip: flags.ip,
      user_id: flags.user,
      reason: flags.reason,
    });
    return print(json ? result : `blocked ${result.block.id}`, json);
  }
  if (command === "blocks" && sub === "remove") {
    if (!rest[0]) throw new Error("blocks remove needs a block id");
    const result = await call(base, token, "DELETE", "/blocks", { id: rest[0] });
    return print(json ? result : "block removed", json);
  }

  throw new Error(`unknown command: ${[command, sub].filter(Boolean).join(" ")}`);
}

main().catch((error) => {
  console.error(`vault: ${error.message}`);
  if (error.data) console.error(JSON.stringify(error.data));
  process.exit(1);
});
