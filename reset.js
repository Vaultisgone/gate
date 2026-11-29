import { supabase, projectRef, humanError, $, setLine } from "./common.js";

$("project").textContent = projectRef;

const form = $("reset-form");
const pass = $("password");
const pass2 = $("password-2");
const error = $("error");
const notice = $("notice");

const { data: { session } } = await supabase.auth.getSession();

if (!session) {
  form.hidden = true;
  setLine(error, "This link is invalid or expired. Ask for a fresh one from the sign-in page.");
} else {
  setLine(notice, `Setting a new password for ${session.user.email}.`);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLine(error, "");

  if (pass.value.length < 8) return setLine(error, "Password needs at least 8 characters.");
  if (pass.value !== pass2.value) return setLine(error, "The two passwords don't match.");

  const { error: err } = await supabase.auth.updateUser({ password: pass.value });

  if (err) return setLine(error, humanError(err.message));

  setLine(notice, "Password changed. Returning to sign in…");
  await supabase.auth.signOut();
  setTimeout(() => location.assign("./?changed=1"), 800);
});
