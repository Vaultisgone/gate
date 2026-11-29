import { supabase, basePath } from "./common.js";

/* ---------- helpers ---------- */

const $ = (id) => document.getElementById(id);
const view = $("view");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const num = (n) => Number(n || 0).toLocaleString("en-US");

const ago = (iso) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 604800) return `${Math.round(s / 86400)}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const dateStr = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const localInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const timeStr = (iso) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const icons = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  dot: '<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9Z"/><path d="M10 18a2 2 0 0 0 4 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8-8"/><path d="m16 6 2.5 2.5"/><path d="m13.5 8.5 2.5 2.5"/>',
  license: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 12h7"/><path d="M7 15h4"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6z"/><path d="m9.5 12 1.8 1.8L15 10"/>',
  download: '<path d="M12 3v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 20h16"/>',
  discord: '<path d="M8 6.5c-2 .4-3.5 1.2-4.5 2.3C2 12 2 16 3 19c1.3.7 2.7 1 4 1l.8-1.6c-.7-.2-1.4-.5-2-.9 2.8 1.3 6.6 1.3 9.4 0-.6.4-1.3.7-2 .9L14 20c1.3 0 2.7-.3 4-1 1-3 1-7-.5-10.2-1-1.1-2.5-1.9-4.5-2.3l-.6 1.4c-2-.3-4-.3-6 0z"/>',
  bulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.2 11.1c.7.5 1.2 1.2 1.2 2h4c0-.8.5-1.5 1.2-2A6 6 0 0 0 12 3Z"/>',
  ticket: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
};

const icon = (name, size = 14) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.dot}</svg>`;

const csv = (rows) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");

const copy = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/* ---------- state ---------- */

const state = {
  session: null,
  isAdmin: false,
  apps: [],
  keys: [],
  licenses: [],
  activations: [],
  blocks: [],
  events: [],
  userStats: { total: 0, last30: 0 },
  userDaily: [],
  range: 30,
  tab: "session",
  route: "overview",
};

const ROUTES = {
  overview: "Overview",
  applications: "Applications",
  users: "Users",
  notifications: "Notifications",
  members: "Members",
  keys: "API keys",
  licenses: "Licenses",
  blocks: "Blocks",
  agent: "Agent access",
  protection: "Code protection",
  downloads: "Downloads",
  discord: "Discord bot",
  suggestions: "Suggestions",
  tickets: "Tickets",
};

const GROUPS = {
  overview: "workspace",
  applications: "workspace",
  users: "workspace",
  notifications: "workspace",
  members: "workspace",
  keys: "development",
  licenses: "development",
  blocks: "development",
  agent: "development",
  protection: "development",
  downloads: "development",
  discord: "development",
  suggestions: "platform",
  tickets: "platform",
};

/* ---------- data ---------- */

async function loadAll() {
  const [apps, keys, licenses, activations, blocks, events, stats, daily] = await Promise.all([
    supabase.from("apps").select("*").order("created_at", { ascending: false }),
    supabase.from("api_keys").select("*").order("created_at", { ascending: false }),
    supabase.from("licenses").select("*").order("created_at", { ascending: false }),
    supabase.from("license_activations").select("*").order("created_at", { ascending: false }),
    supabase.from("blocks").select("*").order("created_at", { ascending: false }),
    supabase.from("events").select("*").order("created_at", { ascending: false }).limit(300),
    supabase.rpc("user_stats"),
    supabase.rpc("user_daily", { p_days: 90 }),
  ]);

  if (apps.error) console.error("apps", apps.error);
  if (keys.error) console.error("keys", keys.error);
  if (licenses.error) console.error("licenses", licenses.error);
  if (activations.error) console.error("license_activations", activations.error);
  if (blocks.error) console.error("blocks", blocks.error);
  if (events.error) console.error("events", events.error);
  if (stats.error) console.error("user_stats", stats.error);
  if (daily.error) console.error("user_daily", daily.error);

  state.apps = apps.data ?? [];
  state.keys = keys.data ?? [];
  state.licenses = licenses.data ?? [];
  state.activations = activations.data ?? [];
  state.blocks = blocks.data ?? [];
  state.events = events.data ?? [];
  state.userStats = stats.data ?? { total: 0, last30: 0 };
  state.userDaily = daily.data ?? [];

  $("nav-apps").textContent = String(state.apps.length);
  ticker();
}

function ticker() {
  const el = $("tick");
  if (!el) return;
  const e = state.events[0];
  if (!e) {
    el.textContent = "no traffic yet";
    return;
  }
  el.textContent =
    e.type === "request"
      ? `${timeStr(e.created_at)} · ${e.meta?.endpoint ?? "request"} · ${e.meta?.status ?? ""}`
      : `${timeStr(e.created_at)} · ${e.type} · ${e.meta?.email ?? e.meta?.ua?.slice(0, 24) ?? ""}`;
}

/* ---------- series ---------- */

function seriesFrom(items, days, iso, weight) {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - days + 1);

  const buckets = Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return { key: d.toISOString().slice(0, 10), date: d, value: 0 };
  });
  const index = new Map(buckets.map((b, i) => [b.key, i]));

  for (const item of items) {
    const raw = iso(item);
    if (!raw) continue;
    const key = new Date(raw).toISOString().slice(0, 10);
    const i = index.get(key);
    if (i !== undefined) buckets[i].value += weight ? weight(item) : 1;
  }
  return buckets;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return m * p;
}

const sessionSeries = () => seriesFrom(state.events.filter((e) => e.type === "session"), state.range, (e) => e.created_at);
const userSeries = () =>
  seriesFrom(
    state.userDaily.map((r) => ({ date: r.day + "T00:00:00Z", weight: r.count })),
    state.range,
    (r) => r.date,
    (r) => r.weight
  );
const licenseSeries = () => seriesFrom(state.licenses, state.range, (l) => l.created_at);
const blockSeries = () => seriesFrom(state.events.filter((e) => e.type === "block"), state.range, (e) => e.created_at);

function currentSeries() {
  if (state.tab === "user") return userSeries();
  if (state.tab === "license") return licenseSeries();
  if (state.tab === "block") return blockSeries();
  return sessionSeries();
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/* ---------- signal chart ---------- */

function signalChart(buckets) {
  const W = 900;
  const H = 176;
  const padL = 28;
  const padB = 18;
  const padT = 10;
  const padR = 6;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = buckets.length;
  const max = niceMax(Math.max(...buckets.map((b) => b.value), 1));
  const slot = plotW / n;
  const bw = Math.max(1.5, Math.min(9, slot * 0.55));

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f);
      return `<line class="grid-line" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>
        <text class="ylab" x="${padL - 7}" y="${y + 3}" text-anchor="end">${Math.round(max * f)}</text>`;
    })
    .join("");

  const bars = buckets
    .map((b, i) => {
      const h = (b.value / max) * plotH;
      if (h <= 0) return "";
      const x = padL + slot * i + slot / 2 - bw / 2;
      return `<rect class="bar${i === n - 1 ? " last" : ""}" x="${x.toFixed(1)}" y="${(padT + plotH - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"><title>${b.key}: ${b.value}</title></rect>`;
    })
    .join("");

  const idx = new Set([0, Math.round((n - 1) * 0.33), Math.round((n - 1) * 0.66), n - 1]);
  const xlabels = buckets
    .map((b, i) => {
      if (!idx.has(i)) return "";
      const x = padL + slot * i + slot / 2;
      return `<text class="xlab" x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle">${b.date.getUTCDate()} ${b.date.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${bars}${xlabels}</svg>`;
}

/* ---------- views ---------- */

function renderOverview() {
  const sessions = state.events.filter((e) => e.type === "session");
  const active = sessions.filter((e) => Date.now() - new Date(e.created_at).getTime() < 86_400_000).length;
  const today = sessions.filter((e) => new Date(e.created_at).getTime() >= startOfToday()).length;

  const users = state.userStats;
  const rest = Math.max(0, users.total - users.last30);
  const pct = rest > 0 ? Math.round((users.last30 / rest) * 1000) / 10 : users.last30 > 0 ? 100 : 0;

  const activeLicenses = state.licenses.filter((l) => l.status === "active").length;
  const lic30 = state.licenses.filter((l) => Date.now() - new Date(l.created_at).getTime() < 30 * 86_400_000).length;
  const requestsToday = state.events.filter(
    (e) => e.type === "request" && new Date(e.created_at).getTime() >= startOfToday()
  ).length;

  const series = currentSeries();
  const sum = series.reduce((a, b) => a + b.value, 0);
  const base = state.tab === "user" ? "user" : state.tab === "license" ? "license" : state.tab === "block" ? "block" : "session";
  const label = sum === 1 ? base : base + "s";

  const reqs = state.events.filter((e) => e.type === "request");
  const byRoute = new Map();
  for (const e of reqs) {
    const path = e.meta?.endpoint ?? "—";
    const code = e.meta?.status ?? 0;
    const k = `${path}|${code}`;
    const cur = byRoute.get(k) ?? { path, code, count: 0 };
    cur.count += 1;
    byRoute.set(k, cur);
  }
  const endpoints = [...byRoute.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  const recent = state.events.slice(0, 9);

  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">system status</span>
        <h1 class="page">Overview</h1>
      </div>
      <div class="tools">
        <div class="ranges" id="range-seg">
          ${[7, 14, 30, 90].map((d) => `<button data-days="${d}" class="${d === state.range ? "is-on" : ""}">${d}d</button>`).join("")}
        </div>
        <button class="icon-btn" id="refresh" title="Refresh">${icon("refresh", 12)}</button>
        <button class="btn-primary" id="new-app">${icon("plus", 12)} application</button>
      </div>
    </div>

    <div class="strip">
      <div class="cell">
        <span class="k"><i class="led"></i>sessions</span>
        <span class="v">${num(active)}</span>
        <span class="s">${num(today)} today</span>
      </div>
      <div class="cell">
        <span class="k">users</span>
        <span class="v">${num(users.total)}</span>
        <span class="s">+${num(users.last30)} / 30d${users.last30 ? `<span class="delta">+${pct}%</span>` : ""}</span>
      </div>
      <div class="cell">
        <span class="k">licenses</span>
        <span class="v">${num(activeLicenses)}</span>
        <span class="s">+${num(lic30)} / 30d</span>
      </div>
      <div class="cell">
        <span class="k">requests</span>
        <span class="v">${num(requestsToday)}</span>
        <span class="s">today</span>
      </div>
    </div>

    <div class="grid">
      <section class="panel">
        <div class="panel-bar">
          <span class="kicker">signal — ${state.range}d</span>
          <div class="tabs" id="act-tabs">
            ${[
              ["session", "sessions"],
              ["user", "users"],
              ["license", "licenses"],
              ["block", "blocks"],
            ]
              .map(([k, l]) => `<button class="tab ${state.tab === k ? "is-on" : ""}" data-tab="${k}">${l}</button>`)
              .join("")}
          </div>
          <button class="link-btn" id="csv">csv ↓</button>
        </div>
        <div class="chart" id="chart">${signalChart(series)}</div>
        <div class="panel-foot"><b>${num(sum)}</b> ${label} · ${series.length}d <span class="pill">${num(Math.round((sum / series.length) * 10) / 10)}/day</span></div>
        <p class="panel-note">${note()}</p>
      </section>

      <section class="panel">
        <div class="panel-bar"><span class="kicker">endpoints</span><span class="link-btn">${reqs.length} calls</span></div>
        ${
          endpoints.length
            ? endpoints
                .map(
                  (e) => `<div class="ep"><span class="code">${esc(e.code)}</span><span class="path">${esc(e.path)}</span><span class="n">${e.count}</span></div>`
                )
                .join("")
            : `<div class="empty">no api calls yet</div>`
        }
      </section>
    </div>

    <section class="panel" style="margin-top:12px">
      <div class="panel-bar"><span class="kicker">recent events</span><a class="link-btn" href="#/notifications">log →</a></div>
      ${
        recent.length
          ? recent
              .map(
                (e) => `<div class="log-row">
                  <span class="lt">${timeStr(e.created_at)}</span>
                  <span class="lk">${e.type === "request" ? "request" : e.type}</span>
                  <span class="lp">${esc(detail(e))}</span>
                  <span class="lc">${esc(code(e))}</span>
                </div>`
              )
              .join("")
          : `<div class="empty">nothing recorded yet</div>`
      }
    </section>
  `;

  bindOverview();
}

function detail(e) {
  if (e.type === "request") return `${e.meta?.endpoint ?? ""}`;
  if (e.type === "session") return String(e.meta?.ua ?? "portal").slice(0, 60);
  if (e.type === "license") return `${e.meta?.email ?? ""} · ${e.meta?.plan ?? ""}`;
  if (e.type === "block") return String(e.meta?.reason ?? "blocked");
  return "";
}

function code(e) {
  if (e.type === "request") return String(e.meta?.status ?? "");
  if (e.type === "session") return "in";
  if (e.type === "license") return "lic";
  return "";
}

function note() {
  if (state.tab === "user") return "aggregate signups — profile rows stay private";
  if (state.tab === "license") return "licenses issued from this console";
  if (state.tab === "block") return "blocks reported by your server";
  return "sign-ins recorded through the portal";
}

function bindOverview() {
  document.querySelectorAll("#range-seg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.range = Number(b.dataset.days);
      render();
    })
  );
  document.querySelectorAll("#act-tabs button").forEach((b) =>
    b.addEventListener("click", () => {
      state.tab = b.dataset.tab;
      render();
    })
  );
  $("refresh").addEventListener("click", async () => {
    await loadAll();
    render();
    toast("refreshed", "data pulled from supabase");
  });
  $("new-app").addEventListener("click", openNewApp);
  $("csv").addEventListener("click", downloadCsv);
}

function downloadCsv() {
  const series = currentSeries();
  const rows = [["day", state.tab], ...series.map((b) => [b.key, b.value])];
  const blob = new Blob([csv(rows)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `vault-studio-${state.tab}-${state.range}d.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderApplications() {
  const rows = state.apps
    .map((app) => {
      const keyCount = state.keys.filter((k) => k.app_id === app.id).length;
      return `<div class="mrow">
        <div><span class="app-name">${esc(app.name)}</span><span class="sub">${dateStr(app.created_at)}</span></div>
        <span class="sub">${esc(app.id)}</span>
        <span>${keyCount} key${keyCount === 1 ? "" : "s"}</span>
        <span>${dateStr(app.created_at)}</span>
        <div class="actions">
          <button class="link-btn" data-copy-app="${esc(app.id)}">copy id</button>
          <a class="link-btn" href="#/keys">keys</a>
          <button class="link-btn danger" data-del-app="${esc(app.id)}" data-name="${esc(app.name)}">delete</button>
        </div>
      </div>`;
    })
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">workspace</span>
        <h1 class="page">Applications</h1>
      </div>
      <div class="tools">
        <button class="btn-primary" id="new-app">${icon("plus", 12)} application</button>
      </div>
    </div>
    <p class="hint-row">each application owns its keys, licenses and session events</p>
    <div class="manifest">
      ${
        state.apps.length
          ? `<div class="mhead"><span>application</span><span>id</span><span>keys</span><span>created</span><span></span></div>${rows}`
          : `<div class="empty">no applications yet — create one to mint a key</div>`
      }
    </div>
  `;

  $("new-app").addEventListener("click", openNewApp);
  view.querySelectorAll("[data-copy-app]").forEach((b) =>
    b.addEventListener("click", async () => {
      (await copy(b.dataset.copyApp)) ? toast("copied", "application id on clipboard") : toast("copy failed", "clipboard unavailable");
    })
  );
  view.querySelectorAll("[data-del-app]").forEach((b) =>
    b.addEventListener("click", () => confirmDeleteApp(b.dataset.delApp, b.dataset.name))
  );
}

function renderUsers() {
  const series = userSeries();
  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">workspace</span>
        <h1 class="page">Users</h1>
      </div>
      <div class="tools">
        <div class="ranges" id="range-seg">
          ${[7, 14, 30, 90].map((d) => `<button data-days="${d}" class="${d === state.range ? "is-on" : ""}">${d}d</button>`).join("")}
        </div>
      </div>
    </div>

    <div class="strip two">
      <div class="cell">
        <span class="k">total users</span>
        <span class="v">${num(state.userStats.total)}</span>
        <span class="s">accounts through the portal</span>
      </div>
      <div class="cell">
        <span class="k">new / 30d</span>
        <span class="v">${num(state.userStats.last30)}</span>
        <span class="s">signups, all applications</span>
      </div>
    </div>

    <section class="panel">
      <div class="panel-bar"><span class="kicker">signups — ${state.range}d</span></div>
      <div class="chart">${signalChart(series)}</div>
      <div class="panel-foot"><b>${num(series.reduce((a, b) => a + b.value, 0))}</b> users · ${series.length}d</div>
      <p class="panel-note">aggregate counts only — row-level security keeps profiles private</p>
    </section>
  `;

  document.querySelectorAll("#range-seg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.range = Number(b.dataset.days);
      render();
    })
  );
}

function renderNotifications() {
  const rows = state.events
    .slice(0, 80)
    .map(
      (e) => `<div class="row">
        <span class="chip">${esc(e.type)}</span>
        <div class="grow"><div class="nm">${esc(detail(e))}</div><div class="sub">${esc(code(e))}</div></div>
        <span class="sub">${ago(e.created_at)}</span>
      </div>`
    )
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">workspace</span>
        <h1 class="page">Notifications</h1>
      </div>
    </div>
    <p class="hint-row">raw event stream — sign-ins, licenses, blocks, api calls</p>
    <div class="rows">${rows || `<div class="empty">nothing yet</div>`}</div>
  `;
}

function renderKeys() {
  const appName = (id) => state.apps.find((a) => a.id === id)?.name ?? "—";
  const rows = state.keys
    .map(
      (k) => `<div class="row">
        <div class="grow">
          <div class="nm">${esc(k.name)}</div>
          <div class="sub">${esc(k.prefix)}… · ${esc(appName(k.app_id))}</div>
        </div>
        <span class="chip">${k.last_used_at ? "used " + ago(k.last_used_at) : "unused"}</span>
        <button class="link-btn danger" data-del-key="${esc(k.id)}" data-name="${esc(k.name)}">revoke</button>
      </div>`
    )
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">development</span>
        <h1 class="page">API keys</h1>
      </div>
      <div class="tools"><button class="btn-primary" id="new-key">${icon("plus", 12)} key</button></div>
    </div>
    <p class="hint-row">shown once — only a sha-256 hash and prefix are stored</p>
    <div class="rows">${rows || `<div class="empty">no keys — ${state.apps.length ? "create one" : "make an application first"}</div>`}</div>
  `;

  $("new-key").addEventListener("click", openNewKey);
  view.querySelectorAll("[data-del-key]").forEach((b) =>
    b.addEventListener("click", () => confirmRevokeKey(b.dataset.delKey, b.dataset.name))
  );
}

function renderLicenses() {
  const appName = (id) => state.apps.find((a) => a.id === id)?.name ?? "unassigned";

  const rows = state.licenses
    .map((l) => {
      const devices = state.activations.filter((a) => a.license_id === l.id).length;
      const max = l.max_activations ?? 1;
      const expired = l.expires_at && new Date(l.expires_at).getTime() <= Date.now();
      const status = l.status !== "active" ? l.status : expired ? "expired" : "active";
      const statusClass = status === "active" ? "ok" : "off";
      const duration = l.expires_at ? dateStr(l.expires_at) : "lifetime";

      return `<div class="row">
        <div class="grow">
          <div class="nm">${esc(l.email)}</div>
          <div class="sub">${esc(appName(l.app_id))} · ${esc(l.plan)} · ${esc(l.key)}</div>
          <div class="sub">${esc(duration)} · ${devices}/${max} devices</div>
        </div>
        <span class="chip ${statusClass}">${esc(status)}</span>
        <button class="link-btn" data-copy-lic="${esc(l.key)}">copy</button>
        <button class="link-btn" data-manage-lic="${esc(l.id)}">manage</button>
      </div>`;
    })
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">development</span>
        <h1 class="page">Licenses</h1>
      </div>
      <div class="tools"><button class="btn-primary" id="new-lic">${icon("plus", 12)} license</button></div>
    </div>
    <p class="hint-row">each key belongs to a product; duration and device slots are enforced by the API</p>
    <div class="rows">${rows || `<div class="empty">no licenses yet</div>`}</div>
  `;

  $("new-lic").addEventListener("click", openNewLicense);
  view.querySelectorAll("[data-copy-lic]").forEach((b) =>
    b.addEventListener("click", async () => {
      (await copy(b.dataset.copyLic)) ? toast("copied", "license key on clipboard") : toast("copy failed", "clipboard unavailable");
    })
  );
  view.querySelectorAll("[data-manage-lic]").forEach((b) =>
    b.addEventListener("click", () => manageLicense(b.dataset.manageLic))
  );
}

function manageLicense(id) {
  const lic = state.licenses.find((item) => item.id === id);
  if (!lic) return;
  const devices = state.activations.filter((a) => a.license_id === id).length;
  const max = lic.max_activations ?? 1;
  const expired = lic.expires_at && new Date(lic.expires_at).getTime() <= Date.now();
  const status = lic.status !== "active" ? lic.status : expired ? "expired" : "active";
  const app = state.apps.find((a) => a.id === lic.app_id)?.name ?? "unassigned";
  const duration = lic.expires_at ? dateStr(lic.expires_at) : "lifetime";

  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal">
        <h3>${esc(lic.email)}</h3>
        <p class="hint">${esc(app)} · ${esc(lic.plan)} · ${esc(status)}</p>
        <div class="key-reveal">${esc(lic.key)}</div>
        <div class="rows">
          <div class="row"><div class="grow"><div class="nm">expires</div><div class="sub">${esc(duration)}</div></div><button class="link-btn" id="man-edit">edit</button></div>
          <div class="row"><div class="grow"><div class="nm">devices</div><div class="sub">${devices}/${max} bound</div></div><button class="link-btn" id="man-devices">manage</button></div>
        </div>
        <div class="modal-actions">
          ${devices ? `<button type="button" class="link-btn" id="man-reset">reset devices</button>` : ""}
          ${lic.status === "active"
            ? `<button type="button" class="link-btn danger" id="man-revoke">revoke</button>`
            : `<button type="button" class="link-btn" id="man-restore">restore</button>`}
          <button type="button" class="btn-primary" id="man-close">done</button>
        </div>
      </div>
    </div>`;

  const close = () => $("modal-root").innerHTML = "";
  $("modal-back").addEventListener("click", (e) => { if (e.target.id === "modal-back") close(); });
  $("man-close").addEventListener("click", close);
  $("man-edit").addEventListener("click", () => { close(); editLicenseExpiry(id); });
  $("man-devices").addEventListener("click", () => { close(); showLicenseDevices(id); });
  if ($("man-reset")) $("man-reset").addEventListener("click", () => { close(); confirmResetLicense(id, lic.email); });
  if ($("man-revoke")) $("man-revoke").addEventListener("click", () => { close(); confirmRevokeLicense(id, lic.email); });
  if ($("man-restore")) $("man-restore").addEventListener("click", () => { close(); restoreLicense(id, lic.email); });
}

function renderDownloads() {
  const apiBase = `${window.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/api`;
  view.innerHTML = `
    <div class="head-row">
      <div>
        <span class="kicker">development</span>
        <h1 class="page">Downloads</h1>
      </div>
    </div>
    <p class="hint-row">one bundle, four languages, auth + protection, version 1.0.0</p>
    <div class="rows">
      <div class="row"><div class="grow"><div class="nm">Vault SDK 1.0.0 bundle</div><div class="sub">zip · JS tgz · Python wheel · C# / C++ sources · protection guide</div></div><a class="btn-primary" href="sdk/downloads/vault-sdk-1.0.0.zip" download>download bundle</a></div>
    </div>
    <details class="advanced">
      <summary>install commands</summary>
      <pre class="sdk-code">curl -L https://vault-studio-tau.vercel.app/sdk/downloads/vault-sdk-1.0.0.zip -o vault-sdk.zip
unzip vault-sdk.zip -d vendor/vault-sdk
npm install ./vendor/vault-sdk/vault-studio-auth-1.0.0.tgz
pip install ./vendor/vault-sdk/vault_auth_sdk-1.0.0-py3-none-any.whl</pre>
      <p class="hint-row"><a class="link" href="sdk/install.md" target="_blank" rel="noreferrer">install guide</a> · sha256 <code>2c6b57c469b63366808af4890f5c76f722134c383575f1c4c9eafdc7482eeff3</code></p>
    </details>
    <details class="advanced">
      <summary>individual files</summary>
      <div class="rows">
        <div class="row"><div class="grow"><div class="nm">JavaScript SDK</div><div class="sub">browser + Node 18 · no dependencies</div></div><a class="btn-ghost" href="sdk/javascript/vault-auth.js" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">Python SDK</div><div class="sub">Python 3.9+ · standard library only</div></div><a class="btn-ghost" href="sdk/python/vault_auth.py" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">C# SDK</div><div class="sub">.NET 6+ · HttpClient + System.Text.Json</div></div><a class="btn-ghost" href="sdk/csharp/VaultAuth.cs" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">C++ SDK</div><div class="sub">C++17 · libcurl + nlohmann/json</div></div><a class="btn-ghost" href="sdk/cpp/vault_auth.hpp" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">SDK guide</div><div class="sub">quickstart, errors, HWID notes</div></div><a class="btn-ghost" href="sdk/README.md" target="_blank" rel="noreferrer">open</a></div>
        <div class="row"><div class="grow"><div class="nm">Agent CLI</div><div class="sub">apps, licenses, blocks · delegated agent tokens</div></div><a class="btn-ghost" href="sdk/cli/vault.mjs" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">Agent CLI</div><div class="sub">scoped dev tokens · apps, licenses, blocks</div></div><a class="btn-ghost" href="sdk/cli/vault.mjs" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">Agent CLI guide</div><div class="sub">login, commands, JSON output, scopes</div></div><a class="btn-ghost" href="sdk/cli.md" target="_blank" rel="noreferrer">open</a></div>
        <div class="row"><div class="grow"><div class="nm">C++ protection header</div><div class="sub">string masking + debugger checks</div></div><a class="btn-ghost" href="sdk/cpp/vault_protect.hpp" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">C# protection helper</div><div class="sub">debugger guard + string masking</div></div><a class="btn-ghost" href="sdk/csharp/VaultProtect.cs" download>download</a></div>
        <div class="row"><div class="grow"><div class="nm">Protection guide</div><div class="sub">packers, MSVC flags, release hygiene</div></div><a class="btn-ghost" href="sdk/protection.md" target="_blank" rel="noreferrer">open</a></div>
      </div>
    </details>
    <div class="panel" style="margin-top:16px">
      <div class="panel-bar"><span class="nm">license API base</span><span class="grow"></span><button class="link-btn" id="copy-api">copy</button></div>
      <div class="panel-foot"><pre class="sdk-code">${esc(apiBase)}

const auth = new VaultAuth({ baseUrl: "${esc(apiBase)}", apiKey: "gt_live_…", hwid });
const result = await auth.activate(licenseKey);</pre></div>
    </div>
    <p class="hint-row">create the gt_live_ key under API keys for the same product as the license</p>
  `;
  $("copy-api").addEventListener("click", async () => {
    (await copy(apiBase)) ? toast("copied", "API base on clipboard") : toast("copy failed", "clipboard unavailable");
  });
}

function renderStub(title, overline, body) {
  view.innerHTML = `
    <div class="head-row">
      <div><span class="kicker">${overline}</span><h1 class="page">${title}</h1></div>
    </div>
    <div class="stub"><h3>not wired in this build</h3><p>${body}</p></div>
  `;
}

function renderProtection() {
  view.innerHTML = `
    <div class="head-row">
      <div><span class="kicker">development</span><h1 class="page">Protection</h1></div>
    </div>
    <p class="hint-row">no client-side encryption is uncrackable. raise the cost, keep authority on the server.</p>
    <div class="rows">
      <div class="row"><div class="grow"><div class="nm">Server authority</div><div class="sub">activate once, validate on heartbeat, revoke and ban on the server</div></div><span class="chip ok">required</span></div>
      <div class="row"><div class="grow"><div class="nm">Native packer</div><div class="sub">VMProtect / Themida / Enigma — virtualize the license path</div></div><span class="chip">recommended</span></div>
      <div class="row"><div class="grow"><div class="nm">Build hardening</div><div class="sub">LTCG, CFG, ASLR, code signing, no PDB in the release ZIP</div></div><span class="chip">required</span></div>
      <div class="row"><div class="grow"><div class="nm">Release hygiene</div><div class="sub">private artifacts, SHA-256, version floor, per-customer tracing</div></div><span class="chip">recommended</span></div>
      <div class="row"><div class="grow"><div class="nm">Detection and response</div><div class="sub">HWID/IP blocks, revoke, rotate keys, force updates</div></div><span class="chip ok">live</span></div>
    </div>
    <div class="panel" style="margin-top:16px">
      <div class="panel-bar"><span class="nm">drop-in speed bumps</span><span class="grow"></span><a class="link-btn" href="sdk/protection.md" target="_blank" rel="noreferrer">guide</a></div>
      <div class="panel-foot"><pre class="sdk-code">#include "vault_protect.hpp"

VAULT_GUARD();
auto key = VAULT_STRING("GT-....");</pre></div>
    </div>
    <div class="rows" style="margin-top:16px">
      <div class="row"><div class="grow"><div class="nm">C++ protect header</div><div class="sub">VAULT_STRING + debugger checks</div></div><a class="btn-ghost" href="sdk/cpp/vault_protect.hpp" download>download</a></div>
      <div class="row"><div class="grow"><div class="nm">VMProtect markers</div><div class="sub">optional macros for a licensed VMProtect SDK</div></div><a class="btn-ghost" href="sdk/cpp/vault_vmprotect.hpp" download>download</a></div>
      <div class="row"><div class="grow"><div class="nm">Themida markers</div><div class="sub">optional macros for a licensed Themida SDK</div></div><a class="btn-ghost" href="sdk/cpp/vault_themida.hpp" download>download</a></div>
      <div class="row"><div class="grow"><div class="nm">C# protect helper</div><div class="sub">Guard() + string masking</div></div><a class="btn-ghost" href="sdk/csharp/VaultProtect.cs" download>download</a></div>
    </div>
    <p class="hint-row">a packer is still required for meaningful anti-dump resistance. encryption alone is not a wall.</p>
  `;
}

function renderDiscord() {
  renderStub("Discord bot", "development", "needs a bot token, a host for the gateway, and slash commands for license lookup. external services.");
}

function renderSuggestions() {
  renderStub("Suggestions", "platform", "a feedback board needs a public page plus moderation. not built here.");
}

function renderTickets() {
  renderStub("Tickets", "platform", "support needs an inbox and notifications. not built here.");
}

async function renderMembers() {
  if (!state.isAdmin) {
    view.innerHTML = `
      <div class="head-row">
        <div><span class="kicker">workspace</span><h1 class="page">Members</h1></div>
      </div>
      <div class="stub"><h3>admins only</h3><p>your account is not an admin — ask an owner for access.</p></div>
    `;
    return;
  }

  const { data, error } = await supabase.from("allowed_emails").select("*").order("created_at", { ascending: false });
  if (error) console.error("allowed_emails", error);

  const rows = (data ?? [])
    .map(
      (inv) => `<div class="row">
        <div class="grow">
          <div class="nm">${esc(inv.email)}</div>
          <div class="sub">invited ${dateStr(inv.created_at)}${inv.note ? " · " + esc(inv.note) : ""}</div>
        </div>
        <span class="chip ${inv.role === "admin" ? "ok" : ""}">${esc(inv.role)}</span>
        <button class="link-btn danger" data-del-inv="${esc(inv.email)}">remove</button>
      </div>`
    )
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div><span class="kicker">workspace</span><h1 class="page">Members</h1></div>
    </div>
    <p class="hint-row">invite-only — only these emails can create an account or open the console</p>
    <form class="invite-bar" id="invite-form">
      <input id="inv-email" type="email" placeholder="person@example.com" required autocomplete="off">
      <select id="inv-role">
        <option value="member">member</option>
        <option value="admin">admin</option>
      </select>
      <button class="btn-primary" type="submit">invite</button>
    </form>
    <div class="rows">${rows || `<div class="empty">no invites yet — add the first email</div>`}</div>
  `;

  $("invite-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("inv-email").value.trim().toLowerCase();
    const role = $("inv-role").value;
    if (!email) return;

    const { error: err } = await supabase
      .from("allowed_emails")
      .insert({ email, role, invited_by: state.session.user.id });

    if (err) return toast("invite failed", err.message);

    toast("invited", email);
    renderMembers();
  });

  view.querySelectorAll("[data-del-inv]").forEach((b) =>
    b.addEventListener("click", () => confirmRemoveInvite(b.dataset.delInv))
  );
}

function confirmRemoveInvite(email) {
  openModal({
    title: "remove invite",
    hint: `${esc(email)} can no longer sign up or open the console`,
    body: "",
    submit: "remove",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("allowed_emails").delete().eq("email", email);
      if (error) return fail(error.message);
      closeModal();
      toast("invite removed", email);
      renderMembers();
    },
  });
}

/* ---------- router ---------- */

function render() {
  const route = state.route;
  if (route === "applications") renderApplications();
  else if (route === "users") renderUsers();
  else if (route === "notifications") renderNotifications();
  else if (route === "members") renderMembers();
  else if (route === "keys") renderKeys();
  else if (route === "licenses") renderLicenses();
  else if (route === "blocks") renderBlocks();
  else if (route === "agent") renderAgentAccess();
  else if (route === "downloads") renderDownloads();
  else if (route === "protection") renderProtection();
  else if (route === "discord") renderDiscord();
  else if (route === "suggestions") renderSuggestions();
  else if (route === "tickets") renderTickets();
  else renderOverview();

  $("crumb").textContent = ROUTES[route] ?? "Overview";

  document.querySelectorAll(".menu-item").forEach((a) => a.classList.toggle("is-on", a.dataset.route === route));
  document.querySelectorAll(".group").forEach((g) => g.classList.toggle("active", g.dataset.group === GROUPS[route]));
}

function route() {
  const raw = (location.hash || "#/overview").replace(/^#\/?/, "");
  state.route = ROUTES[raw] ? raw : "overview";
  closeGroups();
  render();
}

function closeGroups() {
  document.querySelectorAll(".group.open").forEach((g) => {
    g.classList.remove("open");
    g.querySelector(".group-btn").setAttribute("aria-expanded", "false");
  });
}

/* ---------- modals ---------- */

function closeModal() {
  $("modal-root").innerHTML = "";
}

function openModal({ title, hint, body, submit = "save", onSubmit }) {
  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${hint ? `<p class="hint">${hint}</p>` : ""}
        <form id="modal-form">
          ${body}
          <p class="modal-error" id="modal-error" hidden></p>
          <div class="modal-actions">
            <button type="button" class="link-btn" id="modal-cancel">cancel</button>
            <button type="submit" class="btn-primary">${esc(submit)}</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const form = $("modal-form");
  const error = $("modal-error");
  const back = $("modal-back");

  $("modal-cancel").addEventListener("click", closeModal);
  back.addEventListener("click", (e) => {
    if (e.target === back) closeModal();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    error.hidden = true;
    try {
      await onSubmit(form, (msg) => {
        error.textContent = msg;
        error.hidden = false;
      });
    } catch (err) {
      error.textContent = err.message ?? String(err);
      error.hidden = false;
    }
  });

  const first = form.querySelector("input, select");
  if (first) first.focus();
}

function openNewApp() {
  openModal({
    title: "new application",
    hint: "a name your users will see in consent screens",
    body: `<label><span>name</span><input id="app-name" required maxlength="60" placeholder="my-app"></label>`,
    submit: "create",
    onSubmit: async (form, fail) => {
      const name = form.querySelector("#app-name").value.trim();
      if (!name) return fail("name required");
      const { error } = await supabase.from("apps").insert({ name }).select().single();
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("application created", name);
      location.hash = "#/applications";
      render();
    },
  });
}

async function generateKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const key = "gt_live_" + hex;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { key, hash };
}

function openNewKey() {
  if (!state.apps.length) {
    toast("no applications", "create one before minting a key");
    location.hash = "#/applications";
    return;
  }
  const options = state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("");
  openModal({
    title: "create api key",
    hint: "the full key appears once — only its hash reaches the database",
    body: `
      <label><span>name</span><input id="key-name" required maxlength="60" placeholder="production server"></label>
      <label><span>application</span><select id="key-app" required>${options}</select></label>
    `,
    submit: "create key",
    onSubmit: async (form, fail) => {
      const name = form.querySelector("#key-name").value.trim();
      const appId = form.querySelector("#key-app").value;
      if (!name) return fail("name required");
      const { key, hash } = await generateKey();
      const { error } = await supabase.from("api_keys").insert({ name, app_id: appId, prefix: key.slice(0, 16), hash });
      if (error) return fail(error.message);
      await loadAll();
      closeModal();
      showKeyReveal(key);
      render();
    },
  });
}

function showKeyReveal(key) {
  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal">
        <h3>key created</h3>
        <p class="hint">copy it now — this is the only time it exists in plaintext</p>
        <div class="key-reveal">${esc(key)}</div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="copy-reveal">copy key</button>
          <button type="button" class="link-btn" id="close-reveal">done</button>
        </div>
      </div>
    </div>
  `;
  $("close-reveal").addEventListener("click", closeModal);
  $("copy-reveal").addEventListener("click", async () => {
    (await copy(key)) ? toast("copied", "keep it somewhere safe") : toast("copy failed", "select it manually");
  });
}

function openNewLicense() {
  if (!state.apps.length) {
    toast("no applications", "create a product before issuing a license");
    location.hash = "#/applications";
    return;
  }

  const appOptions = state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("");
  openModal({
    title: "issue license",
    hint: "email + duration is enough. Defaults: 30 days, one device.",
    body: `
      <label><span>application</span><select id="lic-app" required>${appOptions}</select></label>
      <label><span>email</span><input id="lic-email" type="email" required placeholder="customer@example.com"></label>
      <label><span>duration</span><select id="lic-duration">
        <option value="1">1 day</option>
        <option value="7">7 days</option>
        <option value="30" selected>30 days</option>
        <option value="90">90 days</option>
        <option value="365">1 year</option>
        <option value="0">lifetime</option>
      </select></label>
      <details class="advanced">
        <summary>advanced</summary>
        <label><span>plan</span><select id="lic-plan">
          <option value="standard">standard</option>
          <option value="pro">pro</option>
          <option value="team">team</option>
        </select></label>
        <label><span>device slots</span><input id="lic-max" type="number" min="1" max="100" value="1" required></label>
      </details>
    `,
    submit: "issue",
    onSubmit: async (form, fail) => {
      const appId = form.querySelector("#lic-app").value;
      const email = form.querySelector("#lic-email").value.trim();
      const plan = form.querySelector("#lic-plan").value;
      const days = Number(form.querySelector("#lic-duration").value);
      const max = Number(form.querySelector("#lic-max").value);
      if (!appId) return fail("application required");
      if (!email) return fail("email required");
      if (!Number.isInteger(max) || max < 1 || max > 100) return fail("device slots must be 1–100");

      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const key = `GT-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
      const expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;

      const { error } = await supabase.from("licenses").insert({
        app_id: appId,
        email,
        plan,
        key,
        max_activations: max,
        expires_at: expiresAt,
      });
      if (error) return fail(error.message);
      await supabase.from("events").insert({ type: "license", meta: { email, plan, app_id: appId, days, devices: max } });

      closeModal();
      await loadAll();
      toast("license issued", `${email} · ${days > 0 ? `${days}d` : "lifetime"}`);
      render();
    },
  });
}

function confirmRevokeKey(id, name) {
  openModal({
    title: "revoke key",
    hint: `anything using “${esc(name)}” stops authenticating immediately`,
    body: "",
    submit: "revoke",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("api_keys").delete().eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("key revoked", name);
      render();
    },
  });
}

function confirmRevokeLicense(id, email) {
  openModal({
    title: "revoke license",
    hint: `${esc(email)} loses access — the record stays`,
    body: "",
    submit: "revoke",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("licenses").update({ status: "revoked" }).eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("license revoked", email);
      render();
    },
  });
}

function confirmResetLicense(id, email) {
  openModal({
    title: "reset devices",
    hint: `every device bound to ${esc(email)} loses its slot — the license stays`,
    body: "",
    submit: "reset",
    onSubmit: async (_form, fail) => {
      const { error, count } = await supabase
        .from("license_activations")
        .delete({ count: "exact" })
        .eq("license_id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("devices reset", `${count ?? 0} slot${count === 1 ? "" : "s"} cleared`);
      render();
    },
  });
}

async function restoreLicense(id, email) {
  const { error } = await supabase.from("licenses").update({ status: "active" }).eq("id", id);
  if (error) return toast("restore failed", error.message);
  await loadAll();
  toast("license restored", email);
  render();
}

function editLicenseExpiry(id) {
  const lic = state.licenses.find((item) => item.id === id);
  if (!lic) return;
  const current = lic.expires_at ? dateStr(lic.expires_at) : "lifetime";

  openModal({
    title: "edit expiry",
    hint: `${esc(lic.email)} · current ${esc(current)}. New duration starts from now.`,
    body: `
      <label><span>new duration</span><select id="exp-choice">
        <option value="1">1 day</option>
        <option value="7">7 days</option>
        <option value="30" selected>30 days</option>
        <option value="90">90 days</option>
        <option value="365">1 year</option>
        <option value="0">lifetime</option>
      </select></label>
      <label><span>or exact date</span><input id="exp-date" type="datetime-local" min="${localInput(new Date(Date.now() + 60_000).toISOString())}"></label>
    `,
    submit: "save",
    onSubmit: async (form, fail) => {
      const choice = form.querySelector("#exp-choice").value;
      const exact = form.querySelector("#exp-date").value;
      let expiresAt;

      if (exact) {
        const when = new Date(exact);
        if (Number.isNaN(when.getTime())) return fail("invalid date");
        if (when.getTime() <= Date.now()) return fail("date must be in the future");
        expiresAt = when.toISOString();
      } else {
        const days = Number(choice);
        expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
      }

      const { error } = await supabase.from("licenses").update({ expires_at: expiresAt }).eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("expiry updated", expiresAt ? dateStr(expiresAt) : "lifetime");
      render();
    },
  });
}

function showLicenseDevices(id) {
  const lic = state.licenses.find((item) => item.id === id);
  if (!lic) return;
  const devices = state.activations.filter((a) => a.license_id === id);
  const app = state.apps.find((a) => a.id === lic.app_id)?.name ?? "unassigned";

  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal">
        <h3>devices</h3>
        <p class="hint">${esc(lic.email)} · ${esc(app)} · ${devices.length}/${lic.max_activations ?? 1} slots</p>
        <div class="rows">
          ${devices.map((d) => `<div class="row">
            <div class="grow">
              <div class="nm mono">${esc(d.hwid)}</div>
              <div class="sub">last seen ${esc(ago(d.last_seen))} · ip ${esc(d.last_ip || "unknown")}</div>
            </div>
            <button class="link-btn danger" data-ban-hwid="${esc(d.hwid)}">ban hwid</button>
            ${d.last_ip ? `<button class="link-btn danger" data-ban-ip="${esc(d.last_ip)}">ban ip</button>` : ""}
            <button class="link-btn" data-free-id="${esc(d.id)}">free</button>
          </div>`).join("") || `<div class="empty">no devices bound</div>`}
        </div>
        <div class="modal-actions">
          <button type="button" class="link-btn" id="reset-devices">reset all</button>
          <button type="button" class="btn-primary" id="close-devices">done</button>
        </div>
      </div>
    </div>`;

  const close = () => $("modal-root").innerHTML = "";
  $("close-devices").addEventListener("click", close);
  $("modal-back").addEventListener("click", (e) => { if (e.target.id === "modal-back") close(); });
  $("reset-devices").addEventListener("click", () => {
    close();
    confirmResetLicense(id, lic.email);
  });
  $("modal-root").querySelectorAll("[data-ban-hwid]").forEach((b) =>
    b.addEventListener("click", () => {
      const device = devices.find((d) => d.hwid === b.dataset.banHwid);
      if (device) confirmBanHwid(lic, device);
    })
  );
  $("modal-root").querySelectorAll("[data-ban-ip]").forEach((b) =>
    b.addEventListener("click", () => {
      const device = devices.find((d) => d.last_ip === b.dataset.banIp);
      if (device) confirmBanIp(lic, device);
    })
  );
  $("modal-root").querySelectorAll("[data-free-id]").forEach((b) =>
    b.addEventListener("click", () => {
      const device = devices.find((d) => d.id === b.dataset.freeId);
      if (device) confirmFreeDevice(lic, device);
    })
  );
}

function confirmBanHwid(lic, device) {
  if (!lic.app_id) return toast("no product", "assign this license to an application first");
  openModal({
    title: "ban hwid",
    hint: `${esc(device.hwid)} will be rejected for ${esc(state.apps.find((a) => a.id === lic.app_id)?.name ?? "this product")}`,
    body: `<label><span>reason</span><input id="ban-reason" maxlength="200" value="manual hwid ban"></label>`,
    submit: "ban",
    onSubmit: async (form, fail) => {
      const reason = form.querySelector("#ban-reason").value.trim().slice(0, 200) || "manual hwid ban";
      const { data: existing, error: lookupError } = await supabase
        .from("blocks")
        .select("id")
        .eq("app_id", lic.app_id)
        .eq("hwid", device.hwid)
        .limit(1);
      if (lookupError) return fail(lookupError.message);
      if (!existing?.length) {
        const { error } = await supabase.from("blocks").insert({ app_id: lic.app_id, hwid: device.hwid, reason });
        if (error) return fail(error.message);
      }
      const { error: freeError } = await supabase.from("license_activations").delete().eq("id", device.id);
      if (freeError) return fail(freeError.message);
      closeModal();
      await loadAll();
      toast("hwid banned", device.hwid.slice(0, 24));
      render();
    },
  });
}

function confirmBanIp(lic, device) {
  if (!lic.app_id) return toast("no product", "assign this license to an application first");
  if (!device.last_ip) return toast("no ip", "this device has no captured IP yet");
  openModal({
    title: "ban ip",
    hint: `${esc(device.last_ip)} will be rejected for ${esc(state.apps.find((a) => a.id === lic.app_id)?.name ?? "this product")}`,
    body: `<label><span>reason</span><input id="ban-reason" maxlength="200" value="manual ip ban"></label>`,
    submit: "ban",
    onSubmit: async (form, fail) => {
      const reason = form.querySelector("#ban-reason").value.trim().slice(0, 200) || "manual ip ban";
      const { data: existing, error: lookupError } = await supabase
        .from("blocks")
        .select("id")
        .eq("app_id", lic.app_id)
        .eq("ip", device.last_ip)
        .limit(1);
      if (lookupError) return fail(lookupError.message);
      if (!existing?.length) {
        const { error } = await supabase.from("blocks").insert({ app_id: lic.app_id, ip: device.last_ip, reason });
        if (error) return fail(error.message);
      }
      closeModal();
      await loadAll();
      toast("ip banned", device.last_ip);
      render();
    },
  });
}

function confirmFreeDevice(lic, device) {
  openModal({
    title: "free device",
    hint: `${esc(device.hwid)} loses its slot; it is not banned`,
    body: "",
    submit: "free",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("license_activations").delete().eq("id", device.id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("device slot freed", lic.email);
      render();
    },
  });
}

function renderBlocks() {
  const appName = (id) => state.apps.find((a) => a.id === id)?.name ?? "unassigned";
  const rows = state.blocks
    .map((b) => {
      const value = b.hwid || b.ip || b.user_id || "unknown";
      const kind = b.hwid ? "hwid" : b.ip ? "ip" : "user";
      return `<div class="row">
        <div class="grow">
          <div class="nm mono">${esc(value)}</div>
          <div class="sub">${esc(appName(b.app_id))} · ${kind} · ${esc(b.reason || "no reason")}</div>
        </div>
        <span class="chip">${esc(dateStr(b.created_at))}</span>
        <button class="link-btn danger" data-unblock="${esc(b.id)}">unblock</button>
      </div>`;
    })
    .join("");

  view.innerHTML = `
    <div class="head-row">
      <div><span class="kicker">development</span><h1 class="page">Blocks</h1></div>
      <div class="tools"><button class="btn-primary" id="new-block">${icon("plus", 12)} block</button></div>
    </div>
    <p class="hint-row">blocked HWIDs, IPs or users fail session validation, activation and license validation</p>
    <div class="rows">${rows || `<div class="empty">no blocks — ban a device from a license or add one above</div>`}</div>
  `;

  $("new-block").addEventListener("click", openNewBlock);
  view.querySelectorAll("[data-unblock]").forEach((b) =>
    b.addEventListener("click", () => confirmUnblock(b.dataset.unblock))
  );
}

function openNewBlock() {
  if (!state.apps.length) {
    toast("no applications", "create a product before adding a block");
    location.hash = "#/applications";
    return;
  }
  const options = state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("");
  openModal({
    title: "add block",
    hint: "the block is scoped to one product and applies on the next request",
    body: `
      <label><span>application</span><select id="block-app" required>${options}</select></label>
      <label><span>type</span><select id="block-type">
        <option value="hwid">HWID</option>
        <option value="ip">IP address</option>
      </select></label>
      <label><span>value</span><input id="block-value" required maxlength="200" placeholder="machine id or 203.0.113.9"></label>
      <label><span>reason</span><input id="block-reason" maxlength="200" value="manual block"></label>
    `,
    submit: "block",
    onSubmit: async (form, fail) => {
      const appId = form.querySelector("#block-app").value;
      const type = form.querySelector("#block-type").value;
      const value = form.querySelector("#block-value").value.trim().slice(0, 200);
      const reason = form.querySelector("#block-reason").value.trim().slice(0, 200) || "manual block";
      if (!appId) return fail("application required");
      if (!value) return fail("value required");
      if (type === "ip") {
        const ipv4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
        const ipv6 = /^[0-9a-f:]+$/i;
        if (!ipv4.test(value) && !(ipv6.test(value) && value.includes(":"))) return fail("enter a valid IPv4 or IPv6 address");
      }
      const { data: existing, error: lookupError } = await supabase
        .from("blocks")
        .select("id")
        .eq("app_id", appId)
        .eq(type, value)
        .limit(1);
      if (lookupError) return fail(lookupError.message);
      if (!existing?.length) {
        const { error } = await supabase.from("blocks").insert({ app_id: appId, [type]: value, reason });
        if (error) return fail(error.message);
      }
      closeModal();
      await loadAll();
      toast("block added", value);
      render();
    },
  });
}

function confirmUnblock(id) {
  openModal({
    title: "remove block",
    hint: "the device or user can authenticate again on the next request",
    body: "",
    submit: "unblock",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("blocks").delete().eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("block removed", "");
      render();
    },
  });
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function renderAgentAccess() {
  const { data, error } = await supabase.from("agent_tokens")
    .select("id,name,prefix,scopes,last_used_at,expires_at,revoked_at,created_at")
    .order("created_at", { ascending: false });
  if (error) console.error("agent_tokens", error);

  const rows = (data ?? []).map((t) => {
    const expired = t.expires_at && new Date(t.expires_at).getTime() <= Date.now();
    const status = t.revoked_at ? "revoked" : expired ? "expired" : "active";
    const scopes = Array.isArray(t.scopes) && t.scopes.length ? t.scopes.join(" · ") : "no scopes";
    return `<div class="row">
      <div class="grow">
        <div class="nm">${esc(t.name)}</div>
        <div class="sub">${esc(t.prefix)}… · ${esc(scopes)}</div>
        <div class="sub">last used ${t.last_used_at ? esc(ago(t.last_used_at)) : "never"} · expires ${t.expires_at ? esc(dateStr(t.expires_at)) : "never"}</div>
      </div>
      <span class="chip ${status === "active" ? "ok" : "off"}">${esc(status)}</span>
      ${t.revoked_at ? "" : `<button class="link-btn danger" data-revoke-agent="${esc(t.id)}" data-name="${esc(t.name)}">revoke</button>`}
    </div>`;
  }).join("");

  view.innerHTML = `
    <div class="head-row">
      <div><span class="kicker">development</span><h1 class="page">Agent access</h1></div>
      <div class="tools"><button class="btn-primary" id="new-agent">${icon("plus", 12)} token</button></div>
    </div>
    <p class="hint-row">delegated tokens for CLI and AI agents — no human password is shared</p>
    <div class="rows">${rows || `<div class="empty">no agent tokens — create one for your CLI or agent</div>`}</div>
    <div class="panel" style="margin-top:16px">
      <div class="panel-bar"><span class="nm">agent CLI</span><span class="grow"></span><a class="link-btn" href="sdk/cli/vault.mjs" download>download</a></div>
      <div class="panel-foot"><pre class="sdk-code">node vault.mjs login --token vt_agent_…
node vault.mjs apps list --json
node vault.mjs licenses list --json
node vault.mjs licenses issue --app APP_ID --email buyer@example.com --days 30</pre></div>
    </div>
    <p class="hint-row"><a class="link" href="sdk/cli.md" target="_blank" rel="noreferrer">CLI guide</a> · tokens are scoped, expiring and revocable</p>
  `;

  $("new-agent").addEventListener("click", openNewAgentToken);
  view.querySelectorAll("[data-revoke-agent]").forEach((b) =>
    b.addEventListener("click", () => confirmRevokeAgent(b.dataset.revokeAgent, b.dataset.name))
  );
}

function openNewAgentToken() {
  const scopes = [
    ["apps:read", "read apps"],
    ["apps:write", "create apps"],
    ["licenses:read", "read licenses"],
    ["licenses:write", "issue / revoke / reset licenses"],
    ["blocks:read", "read blocks"],
    ["blocks:write", "add / remove blocks"],
  ];
  openModal({
    title: "create agent token",
    hint: "the full token is shown once. store it in the CLI, never in a repo.",
    body: `
      <label><span>name</span><input id="agent-name" required maxlength="60" placeholder="release agent"></label>
      <fieldset class="scope-set">
        <legend>scopes</legend>
        ${scopes.map(([id, label]) => `<label class="scope"><input type="checkbox" value="${id}" checked> <span>${label}</span></label>`).join("")}
      </fieldset>
      <label><span>expires</span><select id="agent-expiry">
        <option value="30" selected>30 days</option>
        <option value="90">90 days</option>
        <option value="365">1 year</option>
        <option value="0">never</option>
      </select></label>
    `,
    submit: "create token",
    onSubmit: async (form, fail) => {
      const name = form.querySelector("#agent-name").value.trim();
      const selected = [...form.querySelectorAll(".scope input:checked")].map((el) => el.value);
      const days = Number(form.querySelector("#agent-expiry").value);
      if (!name) return fail("name required");
      if (!selected.length) return fail("pick at least one scope");

      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = `vt_agent_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      const expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
      const { error } = await supabase.from("agent_tokens").insert({
        name,
        prefix: token.slice(0, 20),
        hash: await hashToken(token),
        scopes: selected,
        expires_at: expiresAt,
      });
      if (error) return fail(error.message);
      closeModal();
      showAgentTokenReveal(token);
      renderAgentAccess();
    },
  });
}

function showAgentTokenReveal(token) {
  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal">
        <h3>agent token created</h3>
        <p class="hint">copy it now — this is the only time it exists in plaintext</p>
        <div class="key-reveal">${esc(token)}</div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="copy-agent-token">copy token</button>
          <button type="button" class="link-btn" id="close-agent-token">done</button>
        </div>
      </div>
    </div>`;
  $("close-agent-token").addEventListener("click", closeModal);
  $("copy-agent-token").addEventListener("click", async () => {
    (await copy(token)) ? toast("copied", "agent token on clipboard") : toast("copy failed", "select it manually");
  });
}

function confirmRevokeAgent(id, name) {
  openModal({
    title: "revoke agent token",
    hint: `“${esc(name)}” stops working immediately`,
    body: "",
    submit: "revoke",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("agent_tokens")
        .update({ revoked_at: new Date().toISOString() }).eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      toast("agent token revoked", name);
      await renderAgentAccess();
    },
  });
}

function confirmDeleteApp(id, name) {
  openModal({
    title: "delete application",
    hint: `“${esc(name)}” and its keys go away — licenses stay`,
    body: "",
    submit: "delete",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("apps").delete().eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll();
      toast("application deleted", name);
      render();
    },
  });
}

/* ---------- toast ---------- */

let toastTimer = null;

function toast(title, text) {
  clearTimeout(toastTimer);
  $("toast-root").innerHTML = `
    <div class="toast">
      <button class="x" id="toast-x" aria-label="dismiss">✕</button>
      <h4>${esc(title)}</h4>
      <p>${esc(text)}</p>
    </div>
  `;
  $("toast-x").addEventListener("click", () => ($("toast-root").innerHTML = ""));
  toastTimer = setTimeout(() => ($("toast-root").innerHTML = ""), 6000);
}

/* ---------- search ---------- */

const searchIndex = () => [
  ...Object.keys(ROUTES)
    .filter((r) => state.isAdmin || r !== "members")
    .map((r) => ({
    label: ROUTES[r],
    route: r,
    ic: r === "overview" ? "home" : r === "applications" ? "apps" : r === "users" ? "users" : r === "notifications" ? "bell" : r === "keys" ? "key" : r === "licenses" ? "license" : r === "downloads" ? "download" : r === "protection" ? "shield" : r === "discord" ? "discord" : r === "suggestions" ? "bulb" : "ticket",
    sub: "go",
  })),
  ...state.apps.map((a) => ({ label: a.name, route: "applications", ic: "apps", sub: "app" })),
];

function openSearch() {
  const items = searchIndex();
  $("modal-root").innerHTML = `
    <div class="modal-back" id="search-back">
      <div class="modal search-modal">
        <input class="sr-input" id="sr-input" placeholder="jump to…" autocomplete="off">
        <div class="sr-list" id="sr-list"></div>
      </div>
    </div>
  `;
  const input = $("sr-input");
  const list = $("sr-list");
  let matches = items;

  const paint = () => {
    list.innerHTML = matches.length
      ? matches
          .map(
            (m, i) => `<div class="sr-item ${i === 0 ? "is-on" : ""}" data-route="${m.route}">
              ${icon(m.ic, 13)}<span>${esc(m.label)}</span><span class="sub">${esc(m.sub)}</span>
            </div>`
          )
          .join("")
      : `<div class="sr-empty">no match</div>`;

    list.querySelectorAll(".sr-item").forEach((el) => {
      el.addEventListener("click", () => {
        location.hash = `#/${el.dataset.route}`;
        closeModal();
      });
    });
  };

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    matches = items.filter((m) => m.label.toLowerCase().includes(q));
    paint();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const first = list.querySelector(".sr-item");
      if (first) {
        location.hash = `#/${first.dataset.route}`;
        closeModal();
      }
    }
  });

  $("search-back").addEventListener("click", (e) => {
    if (e.target.id === "search-back") closeModal();
  });

  paint();
  input.focus();
}

/* ---------- user menu ---------- */

function openUserMenu() {
  const existing = $("user-dd");
  if (existing) return existing.remove();

  const dd = document.createElement("div");
  dd.className = "dropdown";
  dd.id = "user-dd";
  dd.innerHTML = `
    <div class="dd-email">${esc(state.session.user.email)}</div>
    <button class="dd-item" id="dd-token">copy session token</button>
    <a class="dd-item" href="account.html">account page</a>
    <button class="dd-item" id="dd-out">sign out</button>
  `;
  document.body.appendChild(dd);

  $("dd-token").addEventListener("click", async () => {
    (await copy(state.session.access_token)) ? toast("copied", "bearer token on clipboard") : toast("copy failed", "clipboard unavailable");
    dd.remove();
  });
  $("dd-out").addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.assign(basePath);
  });

  const away = (e) => {
    if (!dd.contains(e.target) && !e.target.closest?.("#user-btn")) {
      dd.remove();
      document.removeEventListener("click", away);
    }
  };
  setTimeout(() => document.addEventListener("click", away), 0);
}

/* ---------- boot ---------- */

const CODE_LINES = [
  "sub_1400A2C0 proc near",
  "  v3 = *(_QWORD *)(a1 + 8);",
  "  if ( !v3 )",
  "    return 0i64;",
  "  v5 = sub_14001B20(v3, a2);",
  "  LOBYTE(v6) = v5 != 0;",
  "  return v6;",
  "loc_401A20:",
  "  mov     rax, [rbp+8]",
  "  xor     ecx, ecx",
  "  test    eax, eax",
  "  jz      short loc_401A3C",
  "  call    sub_14002F10",
  "  lea     rdx, unk_1400A8",
  "  movzx   eax, byte ptr [rax]",
  "  add     rsp, 28h",
  "  retn",
  "db 0x67, 0x8B, 0x45",
  "int __fastcall sub_1400B7A0(",
  "        void *a1, unsigned int a2)",
  "{",
  "  __int64 v2; // rdi",
  "  if ( a2 > 0x40 )",
  "    sub_14006D00(a2);",
  "  return a2;",
  "}",
  "text:00000001400A2C0 ; CODE XREF",
  "  mov     [rsp+arg_0], rbx",
  "  push    rbp",
  "  sub     rsp, 20h",
];

function bits(n) {
  let s = "";
  for (let i = 0; i < n; i++) s += Math.random() < 0.5 ? "0" : "1";
  return s;
}

let fallCols = 0;

function buildFall() {
  const host = $("codefall");
  if (!host) return;
  const count = window.innerWidth < 760 ? 6 : 12;
  if (count === fallCols) return;
  fallCols = count;
  host.innerHTML = "";

  for (let i = 0; i < count; i++) {
    const col = document.createElement("div");
    col.className = "col " + ["bits", "code", "mixed"][i % 3];
    col.style.left = (((i + 0.5) / count) * 100).toFixed(2) + "%";

    const strip = document.createElement("pre");
    strip.className = "strip";
    strip.style.animationDuration = (46 + Math.random() * 62).toFixed(1) + "s";
    strip.style.animationDelay = (-Math.random() * 52).toFixed(1) + "s";
    if (i % 2) strip.style.fontSize = "8px";

    let text = "";
    for (let j = 0; j < 55; j++) {
      const mode = i % 3;
      if (mode === 0) text += bits(38) + "\n";
      else if (mode === 1) text += CODE_LINES[(i * 7 + j) % CODE_LINES.length] + "\n";
      else text += (j % 2 ? bits(32) : CODE_LINES[(i * 5 + j) % CODE_LINES.length]) + "\n";
    }
    strip.textContent = text + text;
    col.appendChild(strip);
    host.appendChild(col);
  }
}

function paintUser(session) {
  const email = session.user.email ?? "";
  const name = email.split("@")[0] || "workspace";
  $("ws-name").textContent = `${name}'s workspace`;
  $("avatar").textContent = (email[0] || "G").toUpperCase();
  document.title = "Vault Studio — Console";
}

async function boot() {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    location.replace(basePath);
    return;
  }

  state.session = session;

  const { data: authorized, error: gateError } = await supabase.rpc("discord_gate_authorized");
  if (gateError || authorized !== true) {
    location.replace(`${basePath}index.html`);
    return;
  }

  const { data: prof } = await supabase.from("profiles").select("is_admin").eq("id", session.user.id).maybeSingle();
  state.isAdmin = !!prof?.is_admin;
  if (state.isAdmin) $("menu-members").hidden = false;

  paintUser(session);
  buildFall();
  window.addEventListener("resize", buildFall);

  await loadAll();
  route();

  window.addEventListener("hashchange", route);

  $("user-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    openUserMenu();
  });

  $("search-open").addEventListener("click", openSearch);

  document.querySelectorAll(".group").forEach((g) => {
    const btn = g.querySelector(".group-btn");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = g.classList.contains("open");
      closeGroups();
      if (!open) {
        g.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
      }
    });
  });

  document.querySelectorAll(".menu-item").forEach((a) => a.addEventListener("click", closeGroups));

  document.addEventListener("click", closeGroups);
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    }
    if (e.key === "Escape") {
      closeModal();
      closeGroups();
    }
  });

  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") location.replace(basePath);
  });
}

boot();
