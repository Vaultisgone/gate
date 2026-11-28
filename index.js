import { supabase, basePath, projectRef, humanError, $, setLine } from "./common.js";

const form = $("auth-form");
const email = $("email");
const password = $("password");
const go = $("go");
const error = $("error");
const notice = $("notice");
const forgot = $("forgot");
const toAccount = $("to-account");
const resetForm = $("reset-form");
const resetEmail = $("reset-email");
const resetError = $("reset-error");
const resetNotice = $("reset-notice");
const back = $("back");

$("project").textContent = projectRef;

if (new URLSearchParams(location.search).get("denied")) {
  setLine(error, "Access revoked — that account is no longer invited.");
}

let mode = "signin";

function renderMode() {
  const signup = mode === "signup";
  $("tab-signin").classList.toggle("is-on", !signup);
  $("tab-signup").classList.toggle("is-on", signup);
  $("tab-signin").setAttribute("aria-selected", String(!signup));
  $("tab-signup").setAttribute("aria-selected", String(signup));
  go.textContent = signup ? "Create account" : "Sign in";
  password.autocomplete = signup ? "new-password" : "current-password";
  setLine(error, "");
  setLine(notice, "");
}

$("tab-signin").addEventListener("click", () => {
  mode = "signin";
  renderMode();
});

$("tab-signup").addEventListener("click", () => {
  mode = "signup";
  renderMode();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLine(error, "");
  setLine(notice, "");

  const mail = email.value.trim();
  const pass = password.value;

  if (pass.length < 8) return setLine(error, "Password needs at least 8 characters.");

  go.disabled = true;
  go.textContent = mode === "signup" ? "Creating…" : "Signing in…";

  if (mode === "signup") {
    const { data: invited } = await supabase.rpc("is_invited", { p_email: mail });

    if (!invited) {
      go.disabled = false;
      go.textContent = "Create account";
      return setLine(error, "That email isn't on the invite list. Ask an admin for access.");
    }

    const { data, error: err } = await supabase.auth.signUp({ email: mail, password: pass });

    go.disabled = false;
    go.textContent = "Create account";

    if (err) return setLine(error, humanError(err.message));

    if (data.session) {
      logSession();
      location.assign(`${basePath}dashboard.html`);
    } else {
      setLine(notice, "Account made. Check your inbox to confirm the address, then sign in.");
    }
    return;
  }

  const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password: pass });

  go.disabled = false;
  go.textContent = "Sign in";

  if (err) return setLine(error, humanError(err.message));

  logSession();
  location.assign(`${basePath}dashboard.html`);
});

async function logSession() {
  try {
    await supabase.from("events").insert({ type: "session", meta: { ua: navigator.userAgent.slice(0, 120) } });
  } catch {
    /* telemetry never blocks the door */
  }
}

forgot.addEventListener("click", () => {
  form.hidden = true;
  forgot.parentElement.hidden = true;
  resetForm.hidden = false;
  resetEmail.value = email.value;
  resetEmail.focus();
});

back.addEventListener("click", () => {
  resetForm.hidden = true;
  form.hidden = false;
  forgot.parentElement.hidden = false;
  setLine(resetError, "");
  setLine(resetNotice, "");
});

resetForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLine(resetError, "");
  setLine(resetNotice, "");

  const { error: err } = await supabase.auth.resetPasswordForEmail(resetEmail.value.trim(), {
    redirectTo: `${location.origin}${basePath}reset.html`,
  });

  if (err) return setLine(resetError, humanError(err.message));

  setLine(resetNotice, "If that address has an account, a reset link is on its way. It lands on a page where you pick a new password.");
});

supabase.auth.getSession().then(({ data }) => {
  if (data.session) {
    toAccount.hidden = false;
    email.value = data.session.user.email ?? "";
  }
});
