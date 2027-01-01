import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useState } from "react";
import { authErrorText, supabase } from "./auth";
import { Api, ConfirmDialog, PageHeader } from "./shared";

const MIN_PASSWORD = 8;

const modes = {
  login: { title: "Log in", action: "Log in", failed: "Could not log in. Try again." },
  signup: { title: "Create account", action: "Create account", failed: "Could not create the account. Check the email and password and try again." },
  forgot: { title: "Forgot password", action: "Send reset link", failed: "Could not send the email. Try again." },
};

type Mode = keyof typeof modes;

export function LoginPage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="app-shell app-shell--text">
      <div className="view">
        <span className="totals-brand">LeanPlate</span>
        {/* The key moves the focus to each new title. */}
        <PageHeader key={title} title={title} />
        {children}
        <nav className="text-links" aria-label="Legal">
          <Link className="text-link" href="/privacy">Privacy</Link>
          <Link className="text-link" href="/terms">Terms</Link>
        </nav>
      </div>
    </main>
  );
}

function PasswordField({ label, isNew, value, onChange }: { label: string; isNew: boolean; value: string; onChange: (value: string) => void }) {
  return (
    <div className="field">
      <label className="confirm-label" htmlFor="password">{label}</label>
      <div className="price-input">
        <input
          id="password"
          type="password"
          autoComplete={isNew ? "new-password" : "current-password"}
          minLength={isNew ? MIN_PASSWORD : undefined}
          aria-describedby={isNew ? "password-hint" : undefined}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {isNew && <p className="view-note" id="password-hint">At least {MIN_PASSWORD} characters</p>}
    </div>
  );
}

export default function LoginView({ firstError, clearFirstError }: { firstError: string; clearFirstError: () => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(firstError);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState("");
  const { title, action, failed } = modes[mode];

  // It is copied in error above. Without this, it shows again after the login.
  useEffect(clearFirstError, [clearFirstError]);

  const change = (next: Mode) => {
    setMode(next);
    setPassword("");
    setError("");
    setUnconfirmed(false);
    setSent("");
  };

  const google = async () => {
    setError("");
    const { error } = await supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
    if (error) setError(authErrorText(error, "Could not open Google. Try again."));
  };

  // Every email note reads the same with and without an account, so nobody can find out who has one.
  // The email limit gives the same note too, because it can count only real accounts.
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    setError("");
    setUnconfirmed(false);
    const auth = supabase!.auth;
    const redirectTo = window.location.origin;
    if (mode === "login") {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) {
        setError(authErrorText(error, failed));
        setUnconfirmed(error.code === "email_not_confirmed");
      }
    } else if (mode === "signup") {
      const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
      if (error && error.code !== "user_already_exists" && error.code !== "over_email_send_rate_limit") setError(authErrorText(error, failed));
      else if (!data.session) setSent(`Open the link we send to ${email} to finish your account. If you used this email here before, also with Google, no email comes. Then log in with Google, or tap Forgot password.`);
    } else {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo });
      if (error && error.code !== "over_email_send_rate_limit") setError(authErrorText(error, failed));
      else setSent(`If ${email} has an account, we send it a link to set a new password.`);
    }
    setWorking(false);
  };

  const resend = async () => {
    setWorking(true);
    const { error } = await supabase!.auth.resend({ type: "signup", email, options: { emailRedirectTo: window.location.origin } });
    setWorking(false);
    setUnconfirmed(false);
    setError(error ? authErrorText(error, "Could not send the email. Try again.") : "");
    if (!error) setSent(`We sent a new link to ${email}. Open it to finish your account.`);
  };

  if (sent) {
    return (
      <LoginPage title="Check your email">
        <p role="status">{sent}</p>
        <p className="view-note">It can take a few minutes. Look in your spam folder too. No email after 10 minutes? Try again later.</p>
        <button className="secondary-button" type="button" onClick={() => change("login")}>Back to log in</button>
      </LoginPage>
    );
  }

  return (
    <LoginPage title={title}>
      {mode !== "forgot" && <button className="secondary-button" type="button" onClick={() => void google()} disabled={working}>Continue with Google</button>}
      <form className="confirm-card" onSubmit={submit}>
        <div className="field">
          <label className="confirm-label" htmlFor="email">Email</label>
          <div className="price-input">
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => {
              setEmail(event.target.value);
              setUnconfirmed(false); // That was about the other email.
            }} />
          </div>
        </div>
        {mode !== "forgot" && <PasswordField key={mode} label="Password" isNew={mode === "signup"} value={password} onChange={setPassword} />}
        {error && <p className="field-error" role="alert">{error}</p>}
        {unconfirmed && <button className="secondary-button" type="button" onClick={() => void resend()} disabled={working}>Send the link again</button>}
        <button className="save" type="submit" disabled={working}>{working ? "Working..." : action}</button>
      </form>
      <div className="text-links">
        {mode === "login" && <button className="plain-button" type="button" onClick={() => change("forgot")} disabled={working}>Forgot password</button>}
        {mode !== "login" && <button className="plain-button" type="button" onClick={() => change("login")} disabled={working}>Back to log in</button>}
        {mode === "login" && <button className="plain-button" type="button" onClick={() => change("signup")} disabled={working}>Create account</button>}
      </div>
    </LoginPage>
  );
}

export function NewPasswordView({ userId, email, onDone }: { userId: string; email: string; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    setError("");
    const auth = supabase!.auth;
    const { data, error: loginError } = await auth.getSession();
    // Another tab can log in someone else. Their password must not change.
    const sameUser = data.session?.user.id === userId;
    const error = loginError ?? (sameUser ? (await auth.updateUser({ password })).error : null);
    setWorking(false);
    if (error || !sameUser) setError(authErrorText(error, "Could not save the new password. Try again."));
    else onDone();
  };

  return (
    <LoginPage title="Set a new password">
      <form className="confirm-card" onSubmit={submit}>
        <p className="view-note">For {email}</p>
        {/* Tells a password manager which account this is. */}
        <input type="hidden" name="username" autoComplete="username" value={email} />
        <PasswordField label="New password" isNew value={password} onChange={setPassword} />
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="save" type="submit" disabled={working}>{working ? "Saving..." : "Save password"}</button>
      </form>
    </LoginPage>
  );
}

export function AccountSection({ api, email }: { api: Api; email: string }) {
  const [working, setWorking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // This always logs out this device, also when the server does not answer. The login screen then replaces this one.
  const logOut = async () => {
    setWorking(true);
    await supabase!.auth.signOut({ scope: "local" });
    setWorking(false);
  };

  const deleteAccount = async () => {
    await api("/account", "Could not delete your account. Try again.", undefined, "DELETE");
    try {
      // shortcut: ticks do not say whose they are, so another user of this browser loses theirs too
      Object.keys(window.localStorage).filter((key) => key.startsWith("leanplate-ticks-")).forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Storage is blocked, so there are no ticks.
    }
    await logOut();
  };

  return (
    <section className="view-section account" aria-labelledby="account-title">
      <h2 className="confirm-label" id="account-title">Account</h2>
      <p>{email}</p>
      <button className="secondary-button" type="button" onClick={() => void logOut()} disabled={working}>{working ? "Logging out..." : "Log out"}</button>
      <button className="plain-button delete-account" type="button" onClick={() => setDeleting(true)} disabled={working}>Delete my account</button>
      {deleting && (
        <ConfirmDialog
          title="Delete your account?"
          text={`This deletes the account ${email} and all its data: meals, photos, weigh-ins, foods, meal plans and settings. You cannot undo this.`}
          action="Delete everything"
          onConfirm={deleteAccount}
          onClose={() => setDeleting(false)}
        />
      )}
    </section>
  );
}
