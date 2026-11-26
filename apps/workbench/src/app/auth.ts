import { FsrsCardsApiError } from "@fsrs-cards/api-client";

import type { BackendInfo } from "../platform";

export type AuthSource = "session" | "backend" | null;

export interface InitialAuth {
  token: string | null;
  source: AuthSource;
}

export function selectInitialToken(
  backend: BackendInfo,
  storedToken: string | null,
  canLogin: boolean,
  loginEnabled: boolean,
): InitialAuth {
  if (canLogin && loginEnabled) {
    return storedToken
      ? { token: storedToken, source: "session" }
      : { token: null, source: null };
  }
  // The desktop launch token and VITE_API_TOKEN apply in local mode only.
  if (backend.token) {
    return { token: backend.token, source: "backend" };
  }
  return { token: null, source: null };
}

export function classifyProbeFailure(input: {
  status: number | undefined;
  canLogin: boolean;
  loginEnabled: boolean;
}): "login" | "error" {
  if (input.status === 401 && input.canLogin && input.loginEnabled) {
    return "login";
  }
  return "error";
}

export function authErrorText(error: unknown): string {
  if (error instanceof FsrsCardsApiError) {
    switch (error.code) {
      case "invalid_credentials":
        return "Email or password is incorrect.";
      case "email_taken":
        return "An account with this email already exists.";
      case "weak_password":
        return error.message;
      case "rate_limited":
        return "Too many attempts. Try again later.";
      case "registration_disabled":
        return "Registration is disabled.";
      case "validation_error":
        return "Check the email and password fields.";
      default:
        return error.status >= 500
          ? "Something went wrong. Try again."
          : error.message;
    }
  }
  return "Cannot reach the server. Try again.";
}
