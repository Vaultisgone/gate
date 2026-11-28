import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const supabase = createClient(window.SUPABASE_URL, window.SUPABASE_KEY);

// Works at "/" and at "/wall/" alike: current directory, as an absolute URL.
export const basePath = location.pathname.replace(/[^/]*$/, "");
export const baseUrl = location.origin + basePath;

export const projectRef = new URL(window.SUPABASE_URL).hostname.split(".")[0];

export function humanError(message) {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/user already registered/i.test(message)) return "That email already has an account. Sign in instead.";
  if (/email not confirmed/i.test(message)) return "Email not confirmed yet — check your inbox.";
  if (/password should be at least/i.test(message)) return "Password is too short.";
  if (/not_invited|not invited/i.test(message)) return "That email isn't on the invite list. Ask an admin for access.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute.";
  if (/unable to validate email/i.test(message)) return "That email address doesn't look right.";
  return message;
}

export function $(id) {
  return document.getElementById(id);
}

export function setLine(el, text) {
  el.textContent = text;
  el.hidden = !text;
}
