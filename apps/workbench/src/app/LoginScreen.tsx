import type { AuthConfig } from "@fsrs-cards/api-client";
import { useState, type FormEvent } from "react";

import styles from "./LoginScreen.module.css";

export interface LoginValues {
  email: string;
  password: string;
  displayName?: string;
}

export interface LoginScreenProps {
  config: AuthConfig;
  busy: boolean;
  error: string | null;
  onSubmit: (mode: "login" | "register", values: LoginValues) => void;
  onClearError?: () => void;
}

export function LoginScreen({
  config,
  busy,
  error,
  onSubmit,
  onClearError,
}: LoginScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const registering = mode === "register";

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSubmit(mode, {
      email,
      password,
      displayName: displayName.trim() || undefined,
    });
  }

  function toggleMode(): void {
    setMode(registering ? "login" : "register");
    onClearError?.();
  }

  return (
    <div className={styles.screen} data-testid="login-screen">
      <form className={styles.card} onSubmit={submit}>
        <h1 className={styles.title}>FSRS Cards</h1>
        <p className={styles.subtitle}>
          {registering
            ? "Create your hosted account."
            : "Sign in to your hosted library."}
        </p>

        <label className={styles.field}>
          Email
          <input
            autoComplete="email"
            autoFocus
            data-testid="auth-email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
        </label>

        {registering ? (
          <label className={styles.field}>
            Display name (optional)
            <input
              autoComplete="nickname"
              data-testid="auth-display-name"
              maxLength={200}
              onChange={(event) => setDisplayName(event.target.value)}
              value={displayName}
            />
          </label>
        ) : null}

        <label className={styles.field}>
          Password
          <input
            autoComplete={registering ? "new-password" : "current-password"}
            data-testid="auth-password"
            minLength={registering ? config.password_min_length : undefined}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        {registering ? (
          <p className={styles.hint}>
            Use at least {config.password_min_length} characters.
          </p>
        ) : null}

        {error ? (
          <p className={styles.error} data-testid="auth-error" role="alert">
            {error}
          </p>
        ) : null}

        <button
          className={styles.submit}
          data-testid="auth-submit"
          disabled={busy}
          type="submit"
        >
          {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
        </button>

        {config.registration_enabled ? (
          <button
            className={styles.toggle}
            data-testid="auth-toggle-register"
            disabled={busy}
            onClick={toggleMode}
            type="button"
          >
            {registering
              ? "Have an account? Sign in"
              : "Need an account? Create one"}
          </button>
        ) : null}

        <p className={styles.footnote}>
          Local desktop libraries do not require an account.
        </p>
      </form>
    </div>
  );
}
