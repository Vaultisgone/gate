import { supabase, basePath } from "./common.js";

/* ---------- tiny helpers ---------- */

const $ = (id) => document.getElementById(id);
const view = $("view");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const num = (n) => Number(n || 0).toLocaleString("en-US");

const ago = (iso) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 604800) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const dateStr = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const icons = {
  home: '<path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.8a3.2 3.2 0 0 1 0 6.4"/><path d="M17.5 14.9c2.1.6 3.5 2.3 3.5 4.6"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9Z"/><path d="M10 18a2 2 0 0 0 4 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8-8"/><path d="m16 6 2.5 2.5"/><path d="m13.5 8.5 2.5 2.5"/>',
  license: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 12h7"/><path d="M7 15h4"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6z"/><path d="m9.5 12 1.8 1.8L15 10"/>',
  download: '<path d="M12 3v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 20h16"/>',
  discord: '<path d="M8 6.5c-2 .4-3.5 1.2-4.5 2.3C2 12 2 16 3 19c1.3.7 2.7 1 4 1l.8-1.6c-.7-.2-1.4-.5-2-.9 2.8 1.3 6.6 1.3 9.4 0-.6.4-1.3.7-2 .9L14 20c1.3 0 2.7-.3 4-1 1-3 1-7-.5-10.2-1-1.1-2.5-1.9-4.5-2.3l-.6 1.4c-2-.3-4-.3-6 0z"/><circle cx="9" cy="13" r=".8" fill="currentColor"/><circle cx="15" cy="13" r=".8" fill="currentColor"/>',
  bulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.2 11.1c.7.5 1.2 1.2 1.2 2h4c0-.8.5-1.5 1.2-2A6 6 0 0 0 12 3Z"/>',
  ticket: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/>',
  dot: '<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
};

const icon = (name, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.dot}</svg>`;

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
  apps: [],
  keys: [],
  licenses: [],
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
  keys: "API keys",
  licenses: "Licenses",
  protection: "Code protection",
  downloads: "Downloads",
  discord: "Discord bot",
  suggestions: "Suggestions",
  tickets: "Tickets",
};

/* ---------- data ---------- */

async function loadAll(quiet = false) {
  const [apps, keys, licenses, events, stats, daily] = await Promise.all([
    supabase.from("apps").select("*").order("created_at", { ascending: false }),
    supabase.from("api_keys").select("*").order("created_at", { ascending: false }),
    supabase.from("licenses").select("*").order("created_at", { ascending: false }),
    supabase.from("events").select("*").order("created_at", { ascending: false }).limit(300),
    supabase.rpc("user_stats"),
    supabase.rpc("user_daily", { p_days: 90 }),
  ]);

  if (apps.error) console.error("apps", apps.error);
  if (keys.error) console.error("keys", keys.error);
  if (licenses.error) console.error("licenses", licenses.error);
  if (events.error) console.error("events", events.error);
  if (stats.error) console.error("user_stats", stats.error);
  if (daily.error) console.error("user_daily", daily.error);

  state.apps = apps.data ?? [];
  state.keys = keys.data ?? [];
  state.licenses = licenses.data ?? [];
  state.events = events.data ?? [];
  state.userStats = stats.data ?? { total: 0, last30: 0 };
  state.userDaily = daily.data ?? [];

  $("nav-apps").textContent = String(state.apps.length);

  if (!quiet) render();
}

/* ---------- buckets / charts ---------- */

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

function niceCeil(v) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return m * p;
}

function barChart(buckets) {
  const W = 900;
  const H = 250;
  const padL = 34;
  const padB = 24;
  const padT = 10;
  const padR = 6;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const values = buckets.map((b) => b.value);
  const max = niceCeil(Math.max(...values, 1));
  const n = buckets.length;
  const slot = plotW / n;
  const bw = Math.max(2, Math.min(14, slot * 0.55));

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f);
      const label = Math.round(max * f);
      return `<line class="grid-line" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>
        <text class="ylab" x="${padL - 8}" y="${y + 3}" text-anchor="end">${label}</text>`;
    })
    .join("");

  const bars = buckets
    .map((b, i) => {
      const h = (b.value / max) * plotH;
      if (h <= 0) return "";
      const x = padL + slot * i + slot / 2 - bw / 2;
      return `<rect class="bar${i === n - 1 ? " last" : ""}" x="${x.toFixed(1)}" y="${(padT + plotH - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1"><title>${b.key}: ${b.value}</title></rect>`;
    })
    .join("");

  const labelIdx = new Set([0, Math.round((n - 1) * 0.24), Math.round((n - 1) * 0.48), Math.round((n - 1) * 0.72), n - 1]);
  const xlabels = buckets
    .map((b, i) => {
      if (!labelIdx.has(i)) return "";
      const x = padL + slot * i + slot / 2;
      return `<text class="xlab" x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle">${b.date.getUTCDate()} ${b.date.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${bars}${xlabels}</svg>`;
}

function lineSpark(values) {
  const w = 96;
  const h = 30;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [
    (i / Math.max(1, values.length - 1)) * (w - 4) + 2,
    h - 3 - (v / max) * (h - 8),
  ]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
    <path d="${d}" stroke="#5c5c5c" stroke-width="1.2"/>
    <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2" fill="#d8d8d8"/>
  </svg>`;
}

function dotSpark(values) {
  const cols = values.slice(-14);
  const w = 93;
  const h = 33;
  const step = 6.5;
  let dots = "";
  cols.forEach((v, i) => {
    const stack = Math.min(v, 6);
    for (let j = 0; j < stack; j++) {
      dots += `<circle cx="${(1.5 + i * step).toFixed(1)}" cy="${31.5 - j * 6}" r="1.5" fill="#8f8f8f"/>`;
    }
  });
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${dots}</svg>`;
}

/* ---------- derived ---------- */

function sessionSeries() {
  return seriesFrom(state.events.filter((e) => e.type === "session"), state.range, (e) => e.created_at);
}

function userSeries() {
  return seriesFrom(
    state.userDaily.map((r) => ({ date: r.day + "T00:00:00Z", weight: r.count })),
    state.range,
    (r) => r.date,
    (r) => r.weight
  );
}

function licenseSeries() {
  return seriesFrom(state.licenses, state.range, (l) => l.created_at);
}

function blockSeries() {
  return seriesFrom(state.events.filter((e) => e.type === "block"), state.range, (e) => e.created_at);
}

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

/* ---------- views ---------- */

function renderOverview() {
  const sessions = state.events.filter((e) => e.type === "session");
  const active = sessions.filter((e) => Date.now() - new Date(e.created_at).getTime() < 86_400_000).length;
  const today = sessions.filter((e) => new Date(e.created_at).getTime() >= startOfToday()).length;

  const users = state.userStats;
  const rest = Math.max(0, users.total - users.last30);
  const pct = rest > 0 ? Math.round((users.last30 / rest) * 1000) / 10 : users.last30 > 0 ? 100 : 0;

  const activeLicenses = state.licenses.filter((l) => l.status === "active");
  const lic30 = state.licenses.filter((l) => Date.now() - new Date(l.created_at).getTime() < 30 * 86_400_000).length;

  const requestsToday = state.events.filter(
    (e) => e.type === "request" && new Date(e.created_at).getTime() >= startOfToday()
  ).length;

  const sSeries = sessionSeries();
  const uSeries = userSeries();
  const lSeries = licenseSeries();

  view.innerHTML = `
    <div class="page-head">
      <h1 class="page">Overview</h1>
      <div class="head-spacer"></div>
      <div class="seg" id="range-seg">
        ${[7, 14, 30, 90].map((d) => `<button data-days="${d}" class="${d === state.range ? "is-on" : ""}">${d}D</button>`).join("")}
      </div>
      <button class="icon-btn" id="refresh" title="Refresh">${icon("refresh", 14)}</button>
      <button class="btn-primary" id="new-app">${icon("plus", 14)} New application</button>
    </div>

    <div class="stats">
      <article class="stat">
        <header><span>Active sessions<i class="live-dot"></i></span></header>
        <strong>${num(active)}</strong>
        <p>${num(today)} started today</p>
        <div class="spark">${dotSpark(sSeries.map((b) => b.value))}</div>
      </article>
      <article class="stat">
        <header><span>Total users</span>${users.last30 ? `<span class="delta">↗ +${pct}%</span>` : ""}</header>
        <strong>${num(users.total)}</strong>
        <p>+${num(users.last30)} in 30 days</p>
        <div class="spark">${lineSpark(uSeries.map((b) => b.value))}</div>
      </article>
      <article class="stat">
        <header><span>Total licenses</span>${lic30 ? `<span class="delta">↗ +${Math.round((lic30 / Math.max(1, activeLicenses.length)) * 1000) / 10}%</span>` : ""}</header>
        <strong>${num(activeLicenses.length)}</strong>
        <p>+${num(lic30)} in 30 days</p>
        <div class="spark">${lineSpark(lSeries.map((b) => b.value))}</div>
      </article>
      <article class="stat">
        <header><span>Requests today</span></header>
        <strong>${num(requestsToday)}</strong>
        <p>No daily limit</p>
      </article>
    </div>

    <section class="activity">
      <div class="act-head">
        <span class="act-title">Activity</span>
        <div class="act-tabs" id="act-tabs">
          ${[
            ["session", "Sessions"],
            ["user", "Users"],
            ["license", "Licenses"],
            ["block", "Blocks"],
          ]
            .map(([k, label]) => `<button data-tab="${k}" class="${state.tab === k ? "is-on" : ""}">${label}</button>`)
            .join("")}
        </div>
        <button class="icon-btn" id="csv" title="Download CSV">${icon("download", 14)}</button>
      </div>
      <div class="chart" id="chart">${barChart(currentSeries())}</div>
      ${activityFoot()}
      <p class="act-note">Buckets in UTC. ${state.tab === "user" ? "Aggregate signups only — profile rows stay private." : state.tab === "license" ? "Counts licenses issued from this console." : state.tab === "block" ? "Blocks appear when your server reports them." : "Sessions are recorded when someone signs in through the portal."}</p>
    </section>
  `;

  bindOverview();
}

function activityFoot() {
  const series = currentSeries();
  const sum = series.reduce((a, b) => a + b.value, 0);
  const base =
    state.tab === "user" ? "user" : state.tab === "license" ? "license" : state.tab === "block" ? "block" : "session";
  const label = sum === 1 ? base : base + "s";
  const perDay = Math.round((sum / series.length) * 10) / 10;
  return `<div class="act-foot"><b>${num(sum)}</b> ${label} in ${series.length} days <span class="pill">${num(perDay)} a day</span></div>`;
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
    await loadAll(true);
    render();
    toast("Refreshed", "Overview data pulled from Supabase.");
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
  a.download = `gate-${state.tab}-${state.range}d.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderApplications() {
  const rows = state.apps
    .map((app) => {
      const keyCount = state.keys.filter((k) => k.app_id === app.id).length;
      return `<div class="row">
        <div class="grow">
          <div class="nm">${esc(app.name)}</div>
          <div class="sub">${esc(app.id)} · created ${dateStr(app.created_at)}</div>
        </div>
        <span class="chip">${keyCount} key${keyCount === 1 ? "" : "s"}</span>
        <div class="right">
          <button class="link-btn" data-copy-app="${esc(app.id)}">copy id</button>
          <a class="link-btn" href="#/keys">API keys</a>
          <button class="link-btn danger" data-del-app="${esc(app.id)}" data-name="${esc(app.name)}">delete</button>
        </div>
      </div>`;
    })
    .join("");

  view.innerHTML = `
    <div class="page-head">
      <h1 class="page">Applications</h1>
      <div class="head-spacer"></div>
      <button class="btn-primary" id="new-app">${icon("plus", 14)} New application</button>
    </div>
    <p class="hint-row">Each application gets its own API keys, licenses and session events.</p>
    <div class="rows">
      ${rows || `<div class="empty">No applications yet. Create one to mint your first API key.</div>`}
    </div>
  `;

  $("new-app").addEventListener("click", openNewApp);
  view.querySelectorAll("[data-copy-app]").forEach((b) =>
    b.addEventListener("click", async () => {
      (await copy(b.dataset.copyApp)) ? toast("Copied", "Application id is on your clipboard.") : toast("Copy failed", "Clipboard unavailable.");
    })
  );
  view.querySelectorAll("[data-del-app]").forEach((b) =>
    b.addEventListener("click", () => confirmDeleteApp(b.dataset.delApp, b.dataset.name))
  );
}

function renderUsers() {
  const series = userSeries();
  view.innerHTML = `
    <div class="page-head">
      <h1 class="page">Users</h1>
      <div class="head-spacer"></div>
      <div class="seg" id="range-seg">
        ${[7, 14, 30, 90].map((d) => `<button data-days="${d}" class="${d === state.range ? "is-on" : ""}">${d}D</button>`).join("")}
      </div>
    </div>
    <div class="stats">
      <article class="stat">
        <header><span>Total users</span></header>
        <strong>${num(state.userStats.total)}</strong>
        <p>every account created through the portal</p>
        <div class="spark">${lineSpark(userSeries().map((b) => b.value))}</div>
      </article>
      <article class="stat">
        <header><span>New in 30 days</span></header>
        <strong>${num(state.userStats.last30)}</strong>
        <p>signups, all applications</p>
      </article>
    </div>
    <section class="activity">
      <div class="act-head"><span class="act-title">Signups</span></div>
      <div class="chart">${barChart(series)}</div>
      <div class="act-foot"><b>${num(series.reduce((a, b) => a + b.value, 0))}</b> users in ${series.length} days</div>
      <p class="act-note">Aggregate counts only, served by a security-definer function. Row-level security keeps profile rows readable by their owner alone.</p>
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
    .slice(0, 50)
    .map((e) => {
      const label =
        e.type === "session" ? "Sign-in recorded" : e.type === "license" ? "License issued" : e.type === "block" ? "Block reported" : "Request logged";
      return `<div class="row">
        <span class="chip">${esc(e.type)}</span>
        <div class="grow"><div class="nm">${label}</div><div class="sub">${esc(JSON.stringify(e.meta ?? {}))}</div></div>
        <span class="sub">${ago(e.created_at)}</span>
      </div>`;
    })
    .join("");

  view.innerHTML = `
    <div class="page-head"><h1 class="page">Notifications</h1></div>
    <p class="hint-row">Everything the platform recorded: sign-ins, licenses, blocks, requests.</p>
    <div class="rows">${rows || `<div class="empty">Nothing yet. Events land here as soon as someone signs in.</div>`}</div>
  `;
}

function renderKeys() {
  const appName = (id) => state.apps.find((a) => a.id === id)?.name ?? "—";
  const rows = state.keys
    .map(
      (k) => `<div class="row">
        <div class="grow">
          <div class="nm">${esc(k.name)}</div>
          <div class="sub">${esc(k.prefix)}… · ${esc(appName(k.app_id))} · created ${dateStr(k.created_at)}</div>
        </div>
        <span class="chip">${k.last_used_at ? "last used " + ago(k.last_used_at) : "never used"}</span>
        <button class="link-btn danger" data-del-key="${esc(k.id)}" data-name="${esc(k.name)}">revoke</button>
      </div>`
    )
    .join("");

  view.innerHTML = `
    <div class="page-head">
      <h1 class="page">API keys</h1>
      <div class="head-spacer"></div>
      <button class="btn-primary" id="new-key">${icon("plus", 14)} Create key</button>
    </div>
    <p class="hint-row">Keys are shown once at creation. Only a SHA-256 hash and the prefix are stored.</p>
    <div class="rows">${rows || `<div class="empty">No keys yet. ${state.apps.length ? "Create one to authenticate your app." : "Make an application first."}</div>`}</div>
  `;

  $("new-key").addEventListener("click", openNewKey);
  view.querySelectorAll("[data-del-key]").forEach((b) =>
    b.addEventListener("click", () => confirmRevokeKey(b.dataset.delKey, b.dataset.name))
  );
}

function renderLicenses() {
  const rows = state.licenses
    .map(
      (l) => `<div class="row">
        <div class="grow">
          <div class="nm">${esc(l.email)}</div>
          <div class="sub">${esc(l.plan)} · ${esc(l.key)}</div>
        </div>
        <span class="chip ${l.status === "active" ? "ok" : "off"}">${esc(l.status)}</span>
        <div class="right">
          <button class="link-btn" data-copy-lic="${esc(l.key)}">copy</button>
          ${l.status === "active" ? `<button class="link-btn danger" data-rev-lic="${esc(l.id)}" data-email="${esc(l.email)}">revoke</button>` : ""}
        </div>
      </div>`
    )
    .join("");

  view.innerHTML = `
    <div class="page-head">
      <h1 class="page">Licenses</h1>
      <div class="head-spacer"></div>
      <button class="btn-primary" id="new-lic">${icon("plus", 14)} Issue license</button>
    </div>
    <p class="hint-row">Licenses this workspace has issued. Revoking keeps the record and flips the status.</p>
    <div class="rows">${rows || `<div class="empty">No licenses yet.</div>`}</div>
  `;

  $("new-lic").addEventListener("click", openNewLicense);
  view.querySelectorAll("[data-copy-lic]").forEach((b) =>
    b.addEventListener("click", async () => {
      (await copy(b.dataset.copyLic)) ? toast("Copied", "License key is on your clipboard.") : toast("Copy failed", "Clipboard unavailable.");
    })
  );
  view.querySelectorAll("[data-rev-lic]").forEach((b) =>
    b.addEventListener("click", () => confirmRevokeLicense(b.dataset.revLic, b.dataset.email))
  );
}

function renderDownloads() {
  view.innerHTML = `
    <div class="page-head"><h1 class="page">Downloads</h1></div>
    <p class="hint-row">What your app needs to talk to this workspace.</p>
    <div class="rows">
      <div class="row">
        <div class="grow"><div class="nm">JavaScript SDK</div><div class="sub">supabase-js v2 · esm + umd</div></div>
        <a class="btn-ghost" href="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm" target="_blank" rel="noreferrer">Open CDN</a>
      </div>
      <div class="row">
        <div class="grow"><div class="nm">REST API reference</div><div class="sub">postgrest + goTrue endpoints</div></div>
        <a class="btn-ghost" href="https://supabase.com/docs/guides/api" target="_blank" rel="noreferrer">Open docs</a>
      </div>
      <div class="row">
        <div class="grow"><div class="nm">Project config</div><div class="sub">${esc(window.SUPABASE_URL)}</div></div>
        <button class="link-btn" id="copy-cfg">copy publishable key</button>
      </div>
    </div>
  `;
  $("copy-cfg").addEventListener("click", async () => {
    (await copy(window.SUPABASE_KEY)) ? toast("Copied", "Publishable key is on your clipboard.") : toast("Copy failed", "Clipboard unavailable.");
  });
}

function renderStub(title, body) {
  view.innerHTML = `
    <div class="page-head"><h1 class="page">${title}</h1></div>
    <div class="stub"><h3>Not wired in this build</h3><p>${body}</p></div>
  `;
}

function renderProtection() {
  renderStub(
    "Code protection",
    "This needs a server-side pipeline: upload a build, obfuscate/encrypt it, serve a loader that decrypts at runtime. Nothing here pretends to do that. When you want it, it plugs into this console as a job queue."
  );
}

function renderDiscord() {
  renderStub(
    "Discord bot",
    "Requires a Discord application (bot token), a host to keep the gateway alive, and slash commands for license lookup. Those are external services — say the word and we wire them up."
  );
}

function renderSuggestions() {
  renderStub("Suggestions", "A feedback board needs a public page plus moderation. Not built here.");
}

function renderTickets() {
  renderStub("Tickets", "Support needs an inbox and notifications. Not built here.");
}

/* ---------- router ---------- */

function render() {
  const route = state.route;
  if (route === "applications") renderApplications();
  else if (route === "users") renderUsers();
  else if (route === "notifications") renderNotifications();
  else if (route === "keys") renderKeys();
  else if (route === "licenses") renderLicenses();
  else if (route === "downloads") renderDownloads();
  else if (route === "protection") renderProtection();
  else if (route === "discord") renderDiscord();
  else if (route === "suggestions") renderSuggestions();
  else if (route === "tickets") renderTickets();
  else renderOverview();

  $("crumb").textContent = ROUTES[route] ?? "Overview";
  document.querySelectorAll(".nav-item").forEach((a) => a.classList.toggle("is-on", a.dataset.route === route));
}

function route() {
  const raw = (location.hash || "#/overview").replace(/^#\/?/, "");
  state.route = ROUTES[raw] ? raw : "overview";
  closeSide();
  render();
}

function closeSide() {
  const side = document.getElementById("side");
  const backdrop = document.getElementById("side-backdrop");
  if (side) side.classList.remove("open");
  if (backdrop) backdrop.hidden = true;
}

/* ---------- modals ---------- */

function closeModal() {
  $("modal-root").innerHTML = "";
}

function openModal({ title, hint, body, submit = "Save", errorEl, onSubmit, danger = false }) {
  $("modal-root").innerHTML = `
    <div class="modal-back" id="modal-back">
      <div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${hint ? `<p class="hint">${hint}</p>` : ""}
        <form id="modal-form">
          ${body}
          <p class="modal-error" id="modal-error" hidden></p>
          <div class="modal-actions">
            <button type="button" class="link-btn" id="modal-cancel">Cancel</button>
            <button type="submit" class="btn-primary">${esc(submit)}</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const form = $("modal-form");
  const error = $("modal-error");
  const back = $("modal-back");

  const close = () => closeModal();
  $("modal-cancel").addEventListener("click", close);
  back.addEventListener("click", (e) => {
    if (e.target === back) close();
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
    title: "New application",
    hint: "A name your users will see in consent screens. ID is generated.",
    body: `<label><span>Name</span><input id="app-name" required maxlength="60" placeholder="my-app"></label>`,
    submit: "Create application",
    onSubmit: async (form, fail) => {
      const name = form.querySelector("#app-name").value.trim();
      if (!name) return fail("Name is required.");
      const { data, error } = await supabase.from("apps").insert({ name }).select().single();
      if (error) return fail(error.message);
      closeModal();
      await loadAll(true);
      toast("Application created", `${name} is ready for keys.`);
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
  const options = state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("");
  if (!state.apps.length) {
    toast("No applications", "Create an application before minting a key.");
    location.hash = "#/applications";
    return;
  }
  openModal({
    title: "Create API key",
    hint: "The full key appears once. Only its hash reaches the database.",
    body: `
      <label><span>Name</span><input id="key-name" required maxlength="60" placeholder="production server"></label>
      <label><span>Application</span><select id="key-app" required>${options}</select></label>
    `,
    submit: "Create key",
    onSubmit: async (form, fail) => {
      const name = form.querySelector("#key-name").value.trim();
      const appId = form.querySelector("#key-app").value;
      if (!name) return fail("Name is required.");
      const { key, hash } = await generateKey();
      const prefix = key.slice(0, 16);
      const { error } = await supabase.from("api_keys").insert({ name, app_id: appId, prefix, hash });
      if (error) return fail(error.message);
      await loadAll(true);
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
        <h3>Key created</h3>
        <p class="hint">Copy it now. This is the only time it exists in plaintext.</p>
        <div class="key-reveal">${esc(key)}</div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="copy-reveal">Copy key</button>
          <button type="button" class="link-btn" id="close-reveal">Done</button>
        </div>
      </div>
    </div>
  `;
  $("close-reveal").addEventListener("click", closeModal);
  $("copy-reveal").addEventListener("click", async () => {
    (await copy(key)) ? toast("Copied", "Keep it somewhere safe.") : toast("Copy failed", "Select the key manually.");
  });
  lastKey = key;
}
let lastKey = null;

function openNewLicense() {
  openModal({
    title: "Issue license",
    hint: "Generates a key bound to an email. Revoking flips it off without deleting the record.",
    body: `
      <label><span>Email</span><input id="lic-email" type="email" required placeholder="customer@example.com"></label>
      <label><span>Plan</span><select id="lic-plan">
        <option value="standard">standard</option>
        <option value="pro">pro</option>
        <option value="team">team</option>
      </select></label>
    `,
    submit: "Issue license",
    onSubmit: async (form, fail) => {
      const email = form.querySelector("#lic-email").value.trim();
      const plan = form.querySelector("#lic-plan").value;
      if (!email) return fail("Email is required.");

      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const key = `GT-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;

      const { error } = await supabase.from("licenses").insert({ email, plan, key });
      if (error) return fail(error.message);

      await supabase.from("events").insert({ type: "license", meta: { email, plan } });

      closeModal();
      await loadAll(true);
      toast("License issued", `${email} · ${plan}`);
      render();
    },
  });
}

function confirmRevokeKey(id, name) {
  openModal({
    title: "Revoke key",
    hint: `Anything using “${esc(name)}” stops authenticating immediately.`,
    body: "",
    submit: "Revoke",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("api_keys").delete().eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll(true);
      toast("Key revoked", name);
      render();
    },
  });
}

function confirmRevokeLicense(id, email) {
  openModal({
    title: "Revoke license",
    hint: `${esc(email)} loses access. The record stays.`,
    body: "",
    submit: "Revoke",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("licenses").update({ status: "revoked" }).eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll(true);
      toast("License revoked", email);
      render();
    },
  });
}

function confirmDeleteApp(id, name) {
  openModal({
    title: "Delete application",
    hint: `“${esc(name)}” and its keys go away. Licenses stay.`,
    body: "",
    submit: "Delete",
    onSubmit: async (_form, fail) => {
      const { error } = await supabase.from("apps").delete().eq("id", id);
      if (error) return fail(error.message);
      closeModal();
      await loadAll(true);
      toast("Application deleted", name);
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
      <button class="x" id="toast-x" aria-label="Dismiss">✕</button>
      <h4>${esc(title)}</h4>
      <p>${esc(text)}</p>
    </div>
  `;
  $("toast-x").addEventListener("click", () => ($("toast-root").innerHTML = ""));
  toastTimer = setTimeout(() => ($("toast-root").innerHTML = ""), 6000);
}

/* ---------- search ---------- */

const searchIndex = () => [
  ...[["overview", "Overview", "home"], ["applications", "Applications", "apps"], ["users", "Users", "users"], ["notifications", "Notifications", "bell"], ["keys", "API keys", "key"], ["licenses", "Licenses", "license"], ["downloads", "Downloads", "download"], ["protection", "Code protection", "shield"], ["discord", "Discord bot", "discord"], ["suggestions", "Suggestions", "bulb"], ["tickets", "Tickets", "ticket"]].map(([route, label, ic]) => ({ label, route, ic, sub: "go" })),
  ...state.apps.map((a) => ({ label: a.name, route: "applications", ic: "apps", sub: "application" })),
];

function openSearch() {
  const items = searchIndex();
  $("modal-root").innerHTML = `
    <div class="modal-back" id="search-back">
      <div class="modal search-modal">
        <input class="sr-input" id="sr-input" placeholder="Jump to…" autocomplete="off">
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
              ${icon(m.ic, 15)}<span>${esc(m.label)}</span><span class="sub">${esc(m.sub)}</span>
            </div>`
          )
          .join("")
      : `<div class="sr-empty">Nothing matches.</div>`;

    list.querySelectorAll(".sr-item").forEach((el, i) => {
      el.addEventListener("click", () => {
        location.hash = `#/${el.dataset.route}`;
        closeModal();
      });
      if (i === 0) el.dataset.first = "1";
    });
  };

  const filter = () => {
    const q = input.value.trim().toLowerCase();
    matches = items.filter((m) => m.label.toLowerCase().includes(q));
    paint();
  };

  input.addEventListener("input", filter);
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
    <button class="dd-item" id="dd-token">Copy session token</button>
    <a class="dd-item" href="account.html">Account page</a>
    <button class="dd-item" id="dd-out">Sign out</button>
  `;
  document.body.appendChild(dd);

  $("dd-token").addEventListener("click", async () => {
    (await copy(state.session.access_token)) ? toast("Copied", "Bearer token on your clipboard.") : toast("Copy failed", "Clipboard unavailable.");
    dd.remove();
  });
  $("dd-out").addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.assign(basePath);
  });

  const away = (e) => {
    if (!dd.contains(e.target) && e.target !== $("user-btn")) {
      dd.remove();
      document.removeEventListener("click", away);
    }
  };
  setTimeout(() => document.addEventListener("click", away), 0);
}

/* ---------- boot ---------- */

function paintUser(session) {
  const email = session.user.email ?? "";
  const name = email.split("@")[0] || "workspace";
  $("user-email").textContent = email;
  $("user-name").textContent = name;
  $("avatar").textContent = (email[0] || "G").toUpperCase();
  $("ws-name").textContent = `${name}'s workspace`;
  document.title = "Gate — Console";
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
  paintUser(session);

  await loadAll();
  route();

  window.addEventListener("hashchange", route);

  $("user-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    openUserMenu();
  });

  $("search-open").addEventListener("click", openSearch);

  $("menu-btn").addEventListener("click", () => {
    document.getElementById("side").classList.add("open");
    $("side-backdrop").hidden = false;
  });
  $("side-backdrop").addEventListener("click", closeSide);
  document.querySelectorAll(".nav-item").forEach((a) => a.addEventListener("click", closeSide));

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    }
    if (e.key === "Escape") closeModal();
  });

  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") location.replace(basePath);
  });
}

boot();
