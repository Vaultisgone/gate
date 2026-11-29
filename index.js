import { supabase, basePath, projectRef, humanError, $, setLine } from "./common.js";

$("project").textContent = projectRef;

const signedOut = $("signed-out");
const signedIn = $("signed-in");
const gateHeading = $("gate-heading");
const gateIntro = $("gate-intro");
const gateStatus = $("gate-status");
const authNotice = $("auth-notice");
const discordSignin = $("discord-signin");
const discordError = $("discord-error");
const reconnect = $("reconnect");
const linkDiscord = $("link-discord");
const reconnectNote = $("reconnect-note");
const codeForm = $("code-form");
const codeInput = $("access-code");
const codeReveal = $("code-reveal");
const codeError = $("code-error");
const codeNotice = $("code-notice");
const codeSubmit = $("code-submit");
const signout = $("signout");

let currentSession = null;
let providerToken = null;
let busy = false;
let codeReady = false;
let evalSeq = 0;

function setBusy(value) {
  busy = value;
  for (const el of [discordSignin, $("go"), $("reset-go"), signout, reconnect, linkDiscord]) {
    if (el) el.disabled = value;
  }
  codeSubmit.disabled = value || !codeReady;
  codeInput.disabled = value || !codeReady;
  codeForm.setAttribute("aria-busy", String(value));
}

function capture(session) {
  if (session?.provider_token) providerToken = session.provider_token;
}

function showSignedOut(message = "", notice = "") {
  codeReady = false;
  setBusy(false);
  signedOut.hidden = false;
  signedIn.hidden = true;
  gateStatus.hidden = true;
  gateHeading.textContent = "Sign in";
  gateIntro.textContent = "Continue with Discord, then enter your private access code.";
  setLine(discordError, message);
  setLine(authNotice, notice);
  setLine(codeError, "");
  setLine(codeNotice, "");
  codeInput.type = "password";
  codeReveal.textContent = "Show";
  codeReveal.setAttribute("aria-label", "Show access code");
}

function showSignedIn(session, hasProviderToken, hasDiscordIdentity = false) {
  codeReady = hasProviderToken;
  signedOut.hidden = true;
  signedIn.hidden = false;
  gateStatus.hidden = true;
  gateHeading.textContent = "Access code";
  gateIntro.textContent = hasProviderToken
    ? "Discord is connected. Enter your private access code to unlock the console."
    : "Verify Discord on this account before entering your private access code.";
  $("identity-label").textContent = session.user.email || session.user.id;
  setLine(authNotice, "");
  setLine(codeError, "");
  setLine(codeNotice, "");
  codeInput.type = "password";
  codeReveal.textContent = "Show";
  codeReveal.setAttribute("aria-label", "Show access code");
  reconnect.hidden = hasProviderToken || !hasDiscordIdentity;
  linkDiscord.hidden = hasProviderToken || hasDiscordIdentity;
  reconnectNote.hidden = hasProviderToken;
  if (!hasProviderToken) {
    reconnectNote.textContent = hasDiscordIdentity
      ? "Discord is linked. Reconnect it to verify this session."
      : "This account does not have Discord linked yet. Link it first, then reconnect.";
  }
  setBusy(false);
  if (hasProviderToken) codeInput.focus();
}

function redirectToDashboard() {
  location.replace(`${basePath}dashboard.html`);
}

async function evaluate(session, message = "") {
  const seq = ++evalSeq;
  if (!session) {
    currentSession = null;
    providerToken = null;
    showSignedOut(message);
    return;
  }

  currentSession = session;
  capture(session);
  signedOut.hidden = true;
  signedIn.hidden = true;
  gateStatus.hidden = false;
  gateStatus.textContent = "Checking your access…";

  const { data: authorized, error: gateError } = await supabase.rpc("discord_gate_authorized");
  if (seq !== evalSeq) return;
  if (gateError) {
    gateStatus.hidden = true;
    showSignedOut("Access service is unavailable. Try again shortly.");
    return;
  }
  if (authorized === true) {
    redirectToDashboard();
    return;
  }

  const token = providerToken || session.provider_token || null;
  let hasDiscordIdentity = false;
  if (!token) {
    try {
      const { data: identities } = await supabase.auth.getUserIdentities();
      hasDiscordIdentity = Boolean(identities?.identities?.some((item) => item.provider === "discord"));
    } catch {
      hasDiscordIdentity = true;
    }
  }
  if (seq !== evalSeq) return;
  showSignedIn(session, Boolean(token), hasDiscordIdentity);
}

async function startDiscord() {
  setLine(discordError, "");
  setBusy(true);
  discordSignin.querySelector("span").textContent = "Connecting…";
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "discord",
      options: { redirectTo: `${location.origin}${basePath}index.html` },
    });
    if (error) {
      setLine(discordError, humanError(error.message));
      setBusy(false);
      discordSignin.querySelector("span").textContent = "Continue with Discord";
    }
  } catch {
    setLine(discordError, "Unable to start Discord sign-in. Try again.");
    setBusy(false);
    discordSignin.querySelector("span").textContent = "Continue with Discord";
  }
}

discordSignin.addEventListener("click", startDiscord);
reconnect.addEventListener("click", startDiscord);
codeReveal.addEventListener("click", () => {
  const visible = codeInput.type === "text";
  codeInput.type = visible ? "password" : "text";
  codeReveal.textContent = visible ? "Show" : "Hide";
  codeReveal.setAttribute("aria-label", visible ? "Show access code" : "Hide access code");
  codeInput.focus();
});

linkDiscord.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    const { error } = await supabase.auth.linkIdentity({
      provider: "discord",
      options: { redirectTo: `${location.origin}${basePath}index.html?linked=1` },
    });
    if (error) {
      setLine(codeError, /already/i.test(error.message)
        ? "That Discord account is already linked to another Vault Studio account."
        : "Could not link Discord. Try again.");
      setBusy(false);
    }
  } catch {
    setLine(codeError, "Could not link Discord. Try again.");
    setBusy(false);
  }
});

codeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  setLine(codeError, "");
  setLine(codeNotice, "");

  const code = codeInput.value.trim();
  codeInput.value = "";
  if (!code) {
    setLine(codeError, "Enter your access code.");
    return;
  }
  if (!currentSession) {
    showSignedOut("Your session ended. Sign in again.");
    return;
  }

  const { data: fresh, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !fresh.session) {
    showSignedOut("Your session ended. Sign in again.");
    return;
  }
  currentSession = fresh.session;
  capture(fresh.session);
  const token = providerToken || fresh.session.provider_token;
  if (!token) {
    showSignedIn(fresh.session, false);
    setLine(codeError, "Reconnect Discord before entering the code.");
    return;
  }

  setBusy(true);
  codeSubmit.textContent = "Checking…";
  try {
    const response = await fetch(`${window.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/discord-gate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${fresh.session.access_token}`,
        apikey: window.SUPABASE_KEY,
      },
      body: JSON.stringify({ provider_token: token, code }),
    });

    if (response.status === 429) {
      setLine(codeError, "Too many attempts. Wait a minute and try again.");
      return;
    }
    if (response.status === 503) {
      setLine(codeError, "Access service is unavailable. Try again shortly.");
      return;
    }
    if (!response.ok) {
      setLine(codeError, "That Discord connection or access code was not accepted.");
      return;
    }

    const { data: authorized, error: gateError } = await supabase.rpc("discord_gate_authorized");
    if (gateError || authorized !== true) {
      setLine(codeError, "Access was not activated for this session. Sign in with Discord and try again.");
      return;
    }
    setLine(codeNotice, "Access granted. Opening the console…");
    setTimeout(redirectToDashboard, 300);
  } catch {
    setLine(codeError, "Could not reach the access service. Try again.");
  } finally {
    codeSubmit.textContent = "Unlock Vault Studio";
    setBusy(false);
  }
});

signout.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  await supabase.auth.signOut();
  currentSession = null;
  providerToken = null;
  showSignedOut("Signed out.");
});

/* ---------- email recovery ---------- */

let mode = "signin";

function renderMode() {
  const signup = mode === "signup";
  $("tab-signin").classList.toggle("is-on", !signup);
  $("tab-signup").classList.toggle("is-on", signup);
  $("tab-signin").setAttribute("aria-selected", String(!signup));
  $("tab-signup").setAttribute("aria-selected", String(signup));
  $("go").textContent = signup ? "Create account" : "Sign in";
  $("password").autocomplete = signup ? "new-password" : "current-password";
  setLine($("error"), "");
  setLine($("notice"), "");
}

$("tab-signin").addEventListener("click", () => {
  mode = "signin";
  renderMode();
});
$("tab-signup").addEventListener("click", () => {
  mode = "signup";
  renderMode();
});

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  setLine($("error"), "");
  setLine($("notice"), "");
  const mail = $("email").value.trim();
  const pass = $("password").value;
  if (pass.length < 8) return setLine($("error"), "Password needs at least 8 characters.");

  setBusy(true);
  $("go").textContent = mode === "signup" ? "Creating…" : "Signing in…";
  try {
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email: mail, password: pass })
      : await supabase.auth.signInWithPassword({ email: mail, password: pass });
    $("password").value = "";
    if (result.error) {
      setLine($("error"), humanError(result.error.message));
      return;
    }
    if (result.data.session) {
      await evaluate(result.data.session);
    } else {
      setLine($("notice"), "Account made. Check your inbox, then sign in.");
    }
  } finally {
    $("go").textContent = mode === "signup" ? "Create account" : "Sign in";
    setBusy(false);
  }
});

$("forgot").addEventListener("click", () => {
  $("auth-form").hidden = true;
  $("forgot").parentElement.hidden = true;
  $("reset-form").hidden = false;
  $("reset-email").value = $("email").value;
  $("reset-email").focus();
});

$("back").addEventListener("click", () => {
  $("reset-form").hidden = true;
  $("auth-form").hidden = false;
  $("forgot").parentElement.hidden = false;
  setLine($("reset-error"), "");
  setLine($("reset-notice"), "");
});

$("reset-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  setLine($("reset-error"), "");
  setLine($("reset-notice"), "");
  setBusy(true);
  try {
    const { error } = await supabase.auth.resetPasswordForEmail($("reset-email").value.trim(), {
      redirectTo: `${location.origin}${basePath}reset.html`,
    });
    if (error) {
      setLine($("reset-error"), humanError(error.message));
      return;
    }
    setLine($("reset-notice"), "If that address has an account, a reset link is on its way.");
  } finally {
    setBusy(false);
  }
});

/* ---------- boot ---------- */

const { data: initial, error: initialError } = await supabase.auth.getSession();
if (initialError) {
  showSignedOut("Could not read your session. Reload the page.");
} else if (initial.session) {
  await evaluate(initial.session);
} else {
  const params = new URLSearchParams(location.search);
  const denied = params.get("denied");
  const changed = params.get("changed");
  showSignedOut(
    window.__bootAuthError
      ? "Discord sign-in was not completed. If your Discord email is not invited, ask an owner for access."
      : denied
        ? "Access revoked."
        : "",
    changed ? "Password changed. Sign in with the new one." : ""
  );
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    currentSession = null;
    providerToken = null;
    showSignedOut();
    return;
  }
  if (session) {
    capture(session);
    void evaluate(session);
  }
});
