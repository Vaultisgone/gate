import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = window.SUPABASE_URL;
const SUPABASE_KEY = window.SUPABASE_KEY;

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const statusEl = document.getElementById("status");
const statusLabel = document.getElementById("status-label");
const listEl = document.getElementById("list");
const emptyEl = document.getElementById("empty");
const countEl = document.getElementById("count");
const formEl = document.getElementById("composer");
const nameEl = document.getElementById("name");
const bodyEl = document.getElementById("body");
const submitEl = document.getElementById("submit");
const errorEl = document.getElementById("error");

const rendered = new Set();
const MAX_ITEMS = 100;
let count = 0;

function setStatus(state, label) {
  statusEl.dataset.state = state;
  statusLabel.textContent = label;
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = !message;
}

function relativeTime(iso) {
  const then = new Date(iso).getTime();
  const secs = Math.round((Date.now() - then) / 1000);
  if (secs < 45) return "just now";
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  if (secs < 604800) return `${Math.round(secs / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function refreshChrome() {
  emptyEl.hidden = count > 0;
  countEl.textContent = `${count} ${count === 1 ? "message" : "messages"}`;
}

function addRow(row) {
  if (!row || rendered.has(row.id)) return;
  rendered.add(row.id);

  const li = document.createElement("li");
  li.className = "item";

  const who = document.createElement("span");
  who.className = "who";
  who.textContent = row.name;

  const when = document.createElement("time");
  when.className = "when";
  when.dateTime = row.created_at;
  when.textContent = relativeTime(row.created_at);
  when.title = new Date(row.created_at).toLocaleString();

  const what = document.createElement("p");
  what.className = "what";
  what.textContent = row.body;

  li.append(who, when, what);

  if (listEl.firstChild) listEl.insertBefore(li, listEl.firstChild);
  else listEl.appendChild(li);

  count += 1;
  while (listEl.children.length > MAX_ITEMS) listEl.lastElementChild.remove();
  refreshChrome();
}

async function loadInitial() {
  const { data, error } = await supabase
    .from("messages")
    .select("id,name,body,created_at")
    .order("created_at", { ascending: false })
    .limit(MAX_ITEMS);

  if (error) {
    setStatus("down", "offline");
    showError("Could not load the wall. Check the console and your Supabase keys.");
    console.error(error);
    return;
  }

  data.reverse().forEach(addRow);
  refreshChrome();
}

function connectRealtime() {
  supabase
    .channel("wall")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      (payload) => addRow(payload.new)
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") setStatus("live", "live");
      else if (status === "CLOSED") setStatus("down", "closed");
      else setStatus("connecting", "reconnecting");
    });
}

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("");

  const name = nameEl.value.trim();
  const body = bodyEl.value.trim();

  if (!name) return showError("Name it first.");
  if (!body) return showError("Empty messages don't stick.");

  submitEl.disabled = true;
  submitEl.textContent = "Posting…";

  const { data, error } = await supabase
    .from("messages")
    .insert({ name, body })
    .select("id,name,body,created_at")
    .single();

  submitEl.disabled = false;
  submitEl.textContent = "Post";

  if (error) {
    setStatus(statusEl.dataset.state === "live" ? "live" : "down", statusEl.dataset.state === "live" ? "live" : "offline");
    showError(error.message);
    console.error(error);
    return;
  }

  bodyEl.value = "";
  addRow(data);
  bodyEl.focus();
});

for (const el of [nameEl, bodyEl]) {
  el.addEventListener("input", () => showError(""));
}

loadInitial();
connectRealtime();
setInterval(() => {
  document.querySelectorAll("time[datetime]").forEach((t) => {
    t.textContent = relativeTime(t.dateTime);
  });
}, 60_000);
