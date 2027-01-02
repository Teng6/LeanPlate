import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useState } from "react";
import type { AuthError } from "@supabase/supabase-js";
import { authErrorText, supabase } from "./auth";
import { Api, ConfirmDialog, PageHeader } from "./shared";

const MIN_PASSWORD = 8;

const modes = {
  login: { title: "Log in to your account", intro: "", action: "Log in", busy: "Logging in...", failed: "Could not log in. Try again." },
  signup: { title: "Create your account", intro: "", action: "Create account", busy: "Creating account...", failed: "Could not create the account. Check the email and password and try again." },
  forgot: { title: "Forgot password", intro: "Enter your email and we will send you a password reset link.", action: "Send reset link", busy: "Sending...", failed: "Could not send the email. Try again." },
};

type Mode = keyof typeof modes;

// These errors tell if an email has an account, so they must look like a success.
// The email limit is one of them, because it can count only real accounts.
function tellsAccount(error: AuthError) {
  return error.code === "user_already_exists" || error.code === "over_email_send_rate_limit";
}

function GoogleIcon() {
  return (
    <svg className="google-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z" />
    </svg>
  );
}

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="m4 4 16 16" />}
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5M3.5 7.5 12 13l8.5-5.5M14.5 18.5l2.5 2.5 4.5-4.5" />
    </svg>
  );
}

function LogOutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 4H5v16h5M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
    </svg>
  );
}

function LoginShell({ children }: { children: ReactNode }) {
  return (
    <main className="app-shell app-shell--text app-shell--login">
      <div className="view">
        {children}
        <nav className="text-links" aria-label="Legal">
          <Link className="text-link" href="/privacy">Privacy</Link>
          <Link className="text-link" href="/terms">Terms</Link>
        </nav>
      </div>
    </main>
  );
}

export function LoginPage({ title, intro, quiet, children }: { title: string; intro?: string; quiet?: boolean; children?: ReactNode }) {
  return (
    <LoginShell>
      <div className={`login-heading${quiet ? " login-heading--quiet" : ""}`}>
        <span className="login-brand">LeanPlate</span>
        {/* The key moves the focus to each new title. */}
        <PageHeader key={title} title={title} />
        {intro && <p className="view-note">{intro}</p>}
      </div>
      {children}
    </LoginShell>
  );
}

function LoginError({ text }: { text: string }) {
  return text && (
    <div className="login-error" role="alert">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16.5v.01" /></svg>
      <span>{text}</span>
    </div>
  );
}

function BusyButton({ busy, busyText, disabled, children, onClick }: { busy: boolean; busyText: string; disabled: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button className="save busy-button" type={onClick ? "button" : "submit"} disabled={disabled} aria-busy={busy} onClick={onClick}>
      {busy && <i className="spinner" aria-hidden="true" />}
      {busy ? busyText : children}
    </button>
  );
}

function PasswordField({ id, label, placeholder, isNew, minLength, value, error, onChange, children }: {
  id: string;
  label: string;
  placeholder: string;
  isNew?: boolean;
  minLength?: number;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <div className="password-heading">
        <label className="confirm-label" htmlFor={id}>{label}</label>
        {children}
      </div>
      <div className="price-input password-input">
        <input
          id={id}
          type={shown ? "text" : "password"}
          placeholder={placeholder}
          autoComplete={isNew ? "new-password" : "current-password"}
          autoCapitalize="none"
          spellCheck={false}
          minLength={minLength}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`} onClick={() => setShown(!shown)}><EyeIcon off={shown} /></button>
      </div>
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

function useNewPassword() {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [different, setDifferent] = useState(false);
  return {
    password,
    again,
    different,
    change: (values: { password?: string; again?: string }) => {
      setPassword(values.password ?? password);
      setAgain(values.again ?? again);
      setDifferent(false);
    },
    check: () => {
      setDifferent(password !== again);
      if (password !== again) document.getElementById("password-again")?.focus();
      return password === again;
    },
  };
}

function NewPasswordFields({ label, againPlaceholder, fields }: { label: string; againPlaceholder: string; fields: ReturnType<typeof useNewPassword> }) {
  return (
    <>
      <PasswordField id="password" label={label} placeholder={`At least ${MIN_PASSWORD} characters`} isNew minLength={MIN_PASSWORD} value={fields.password} onChange={(password) => fields.change({ password })} />
      <PasswordField id="password-again" label="Confirm password" placeholder={againPlaceholder} isNew value={fields.again} error={fields.different ? "The passwords are not the same. Type them again." : undefined} onChange={(again) => fields.change({ again })} />
    </>
  );
}

export default function LoginView({ firstError, clearFirstError }: { firstError: string; clearFirstError: () => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const fields = useNewPassword(); // The login uses only its first password.
  const [working, setWorking] = useState<"" | "submit" | "resend">("");
  const [error, setError] = useState(firstError);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const { title, intro, action, busy, failed } = modes[mode];

  // It is copied in error above. Without this, it shows again after the login.
  useEffect(clearFirstError, [clearFirstError]);

  const change = (next: Mode) => {
    setMode(next);
    fields.change({ password: "", again: "" });
    setError("");
    setUnconfirmed(false);
    setSent(false);
    setResent(false);
  };

  const google = async () => {
    setError("");
    const { error } = await supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
    if (error) setError(authErrorText(error, "Could not open Google. Try again."));
  };

  // Every email note reads the same with and without an account, so nobody can find out who has one.
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working || (mode === "signup" && !fields.check())) return;
    setWorking("submit");
    setError("");
    setUnconfirmed(false);
    const auth = supabase!.auth;
    const redirectTo = window.location.origin;
    const { password } = fields;
    if (mode === "login") {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) {
        setError(authErrorText(error, failed));
        setUnconfirmed(error.code === "email_not_confirmed");
      }
    } else if (mode === "signup") {
      const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
      if (error && !tellsAccount(error)) setError(authErrorText(error, failed));
      else if (!data.session) setSent(true);
    } else {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo });
      if (error && !tellsAccount(error)) setError(authErrorText(error, failed));
      else setSent(true);
    }
    setWorking("");
  };

  const resend = async () => {
    if (working) return;
    setWorking("resend");
    setError("");
    setResent(false);
    const auth = supabase!.auth;
    const redirectTo = window.location.origin;
    const { error } = mode === "forgot"
      ? await auth.resetPasswordForEmail(email, { redirectTo })
      : await auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } });
    setWorking("");
    setUnconfirmed(false);
    // After a login with the right password, these errors tell nothing new, so they can show.
    if (error && (mode === "login" || !tellsAccount(error))) {
      setError(authErrorText(error, "Could not send the email. Try again."));
    } else {
      setResent(sent);
      setSent(true);
    }
  };

  if (sent) {
    return (
      <LoginShell>
        <span className="login-brand">LeanPlate</span>
        <div className="login-sent">
          <div className="login-sent-icon"><MailIcon /></div>
          <PageHeader title="Check your email" />
          <p className="login-sent-text">
            {mode === "forgot"
              ? `If ${email} has an account, we send it a link to set a new password.`
              : `Open the link we send to ${email} to finish your account.`}
          </p>
          {mode === "signup" && <p className="view-note">If you used this email here before, also with Google, no email comes. Then log in with Google, or tap Forgot password.</p>}
          <p className="view-note">It can take a few minutes. Look in your spam folder too.</p>
          <LoginError text={error} />
          <p role="status">{resent ? "We got your request. If no email comes, wait a few minutes before you ask again." : ""}</p>
          <BusyButton busy={working === "resend"} busyText="Sending..." disabled={Boolean(working)} onClick={() => void resend()}>Resend email</BusyButton>
          <button className="plain-button" type="button" onClick={() => change("login")} disabled={Boolean(working)}>Back to log in</button>
        </div>
      </LoginShell>
    );
  }

  return (
    <LoginPage title={title} intro={intro} quiet={mode !== "forgot"}>
      {mode !== "forgot" && (
        <>
          <button className="secondary-button google-button" type="button" onClick={() => void google()} disabled={Boolean(working)}><GoogleIcon />Continue with Google</button>
          <div className="login-or">or</div>
        </>
      )}
      <form className="login-form" onSubmit={submit}>
        <div className="field">
          <label className="confirm-label" htmlFor="email">Email</label>
          <div className="price-input">
            <input id="email" type="email" placeholder="you@example.com" autoComplete="email" required readOnly={Boolean(working)} value={email} onChange={(event) => {
              setEmail(event.target.value);
              setUnconfirmed(false); // That was about the other email.
            }} />
          </div>
        </div>
        {mode === "login" && (
          <PasswordField key="login" id="password" label="Password" placeholder="Enter your password" value={fields.password} onChange={(password) => fields.change({ password })}>
            <button className="plain-button" type="button" onClick={() => change("forgot")} disabled={Boolean(working)}>Forgot password?</button>
          </PasswordField>
        )}
        {mode === "signup" && <NewPasswordFields label="Password" againPlaceholder="Re-enter your password" fields={fields} />}
        <LoginError text={error} />
        {unconfirmed && <button className="secondary-button" type="button" onClick={() => void resend()} disabled={Boolean(working)}>Send the link again</button>}
        <BusyButton busy={working === "submit"} busyText={busy} disabled={Boolean(working)}>{action}</BusyButton>
      </form>
      <p className="login-switch">
        {mode === "login" && "Don't have an account? "}
        {mode === "signup" && "Already have an account? "}
        <button className="plain-button" type="button" onClick={() => change(mode === "login" ? "signup" : "login")} disabled={Boolean(working)}>
          {{ login: "Create account", signup: "Log in", forgot: "Back to log in" }[mode]}
        </button>
      </p>
    </LoginPage>
  );
}

export function NewPasswordView({ userId, email, onDone }: { userId: string; email: string; onDone: () => void }) {
  const fields = useNewPassword();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working || !fields.check()) return;
    setWorking(true);
    setError("");
    const auth = supabase!.auth;
    const { data, error: loginError } = await auth.getSession();
    // Another tab can log in someone else. Their password must not change.
    const sameUser = data.session?.user.id === userId;
    const error = loginError ?? (sameUser ? (await auth.updateUser({ password: fields.password })).error : null);
    setWorking(false);
    if (error || !sameUser) setError(authErrorText(error, "Could not save the new password. Try again."));
    else onDone();
  };

  return (
    <LoginPage title="Reset password" intro={`Choose a new password for your LeanPlate account. For ${email}`}>
      <form className="login-form" onSubmit={submit}>
        {/* Tells a password manager which account this is. */}
        <input type="hidden" name="username" autoComplete="username" value={email} />
        <NewPasswordFields label="New password" againPlaceholder="Re-enter new password" fields={fields} />
        <LoginError text={error} />
        <BusyButton busy={working} busyText="Saving..." disabled={working}>Save password</BusyButton>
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
    <section className="view-section account" aria-label="Account">
      <button className="secondary-button log-out" type="button" onClick={() => void logOut()} disabled={working}><LogOutIcon />{working ? "Logging out..." : "Log out"}</button>
      <p className="view-note">Logged in as {email}</p>
      <button className="plain-button delete-account" type="button" onClick={() => setDeleting(true)} disabled={working}>Delete my account</button>
      {deleting && (
        <ConfirmDialog
          title="Delete your account?"
          text={`This deletes the account ${email} and all its data: meals, photos, weigh-ins, foods, meal plans, settings and coach chat. You cannot undo this.`}
          action="Delete everything"
          onConfirm={deleteAccount}
          onClose={() => setDeleting(false)}
        />
      )}
    </section>
  );
}
