import { createClient, isAuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const authReady = Boolean(url && key);

const inBrowser = typeof window !== "undefined";

// The build also runs this file, and there is no login there.
// The library would leave the tokens of a link in the address or the history, so openLink and cleanAddress do this instead.
export const supabase = inBrowser && url && key ? createClient(url, key, { auth: { detectSessionInUrl: false } }) : null;

// Left out for a user who is logged in: they do not see those buttons.
export const linkAdvice = " Log in, or tap Forgot password to get a new link.";

// Finishes a login from an email link or Google, which put the result in the address.
// recoveringId is the user who opened a reset link.
async function openLink() {
  const result = { recoveringId: "", error: "" };
  if (!supabase) return result;
  const address = new URL(window.location.href);
  const link = new URLSearchParams(address.hash.slice(1));
  const failed = link.get("error") ?? address.searchParams.get("error");
  const access_token = link.get("access_token");
  if (!failed && !access_token) return result;

  const code = link.get("error_code") ?? address.searchParams.get("error_code");
  if (failed || !access_token) {
    result.error = code === "otp_expired"
      ? `This email link is too old or was already used.${linkAdvice}`
      : "Login did not work or was cancelled. Try again.";
    return result;
  }
  const { data, error } = await supabase.auth.setSession({ access_token, refresh_token: link.get("refresh_token") ?? "" });
  if (error) {
    result.error = isAuthRetryableFetchError(error)
      ? "Could not reach the login server, so the link did not work. Check your internet and try again. An email link works only once, so you may need a new one."
      : `This login link did not work.${linkAdvice}`;
  } else if (link.get("type") === "recovery") {
    result.recoveringId = data.user?.id ?? "";
  }
  return result;
}

// Takes the tokens or error out of the address and the history.
// Call it after Next.js has started: before that, Next.js puts the old address back.
export function cleanAddress() {
  const address = new URL(window.location.href);
  if (!address.hash && !address.searchParams.has("error")) return;
  address.hash = "";
  for (const name of ["error", "error_code", "error_description"]) address.searchParams.delete(name);
  window.history.replaceState(null, "", address);
}

// Runs once per page load, also when React runs an effect twice.
export const linkResult = openLink();

const messages: Record<string, string> = {
  invalid_credentials: "Wrong email or password. If you signed up with Google, tap Continue with Google.",
  email_not_confirmed: "Confirm your email first. Open the link we sent you.",
  over_email_send_rate_limit: "Too many emails were sent. Wait a while and try again.",
  over_request_rate_limit: "Too many tries. Wait a few minutes and try again.",
  weak_password: "This password is too easy to guess. Use a longer one with letters and numbers.",
  same_password: "This is your old password. Choose a new one.",
  email_address_invalid: "This email address does not work. Check it and try again.",
};

export function authErrorText(error: unknown, fallback: string) {
  if (isAuthRetryableFetchError(error)) return "Could not reach the login server. Check your internet and try again.";
  return (isAuthError(error) && messages[error.code ?? ""]) || fallback;
}
