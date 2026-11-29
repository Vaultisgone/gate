import { supabase, basePath, projectRef, $ } from "./common.js";

$("project").textContent = projectRef;

const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

const { data: { session } } = await supabase.auth.getSession();

if (!session) {
  location.replace(basePath);
} else {
  const { data: authorized, error } = await supabase.rpc("discord_gate_authorized");
  if (error || authorized !== true) {
    location.replace(`${basePath}index.html`);
  } else {
    render(session);
  }
}

function render(session) {
  const user = session.user;

  $("who").textContent = user.email;
  $("v-email").textContent = user.email;
  $("v-id").textContent = user.id;
  $("v-created").textContent = when(user.created_at);
  $("v-signed").textContent = when(user.last_sign_in_at);

  $("signout").addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.assign(basePath);
  });
}

supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") location.replace(basePath);
});
