import { FsrsCardsApiError } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  authErrorText,
  classifyProbeFailure,
  selectInitialToken,
} from "../src/app/auth";
import type { BackendInfo } from "../src/platform";

const ready: BackendInfo = { status: "ready", baseUrl: "/api" };

describe("selectInitialToken", () => {
  it("ignores stored sessions when login is disabled", () => {
    expect(selectInitialToken(ready, "stored", true, false)).toEqual({
      token: null,
      source: null,
    });
  });

  it("keeps the backend launch token in local mode", () => {
    expect(
      selectInitialToken({ ...ready, token: "launch" }, "stored", false, false),
    ).toEqual({ token: "launch", source: "backend" });
    expect(
      selectInitialToken({ ...ready, token: "env" }, "stored", true, false),
    ).toEqual({ token: "env", source: "backend" });
  });

  it("prefers a stored session in the browser", () => {
    expect(
      selectInitialToken({ ...ready, token: "env" }, "stored", true, true),
    ).toEqual({ token: "stored", source: "session" });
  });

  it("uses the backend token when no session exists", () => {
    expect(
      selectInitialToken({ ...ready, token: "native" }, null, false, true),
    ).toEqual({ token: "native", source: "backend" });
  });

  it("ignores a backend token when browser login is enabled", () => {
    expect(
      selectInitialToken({ ...ready, token: "env" }, null, true, true),
    ).toEqual({ token: null, source: null });
  });

  it("returns no token when login is enabled but none is available", () => {
    expect(selectInitialToken(ready, null, true, true)).toEqual({
      token: null,
      source: null,
    });
  });
});

describe("classifyProbeFailure", () => {
  it("returns to login for a browser 401 when login is enabled", () => {
    expect(
      classifyProbeFailure({
        status: 401,
        canLogin: true,
        loginEnabled: true,
      }),
    ).toBe("login");
  });

  it("shows an error when login is unavailable", () => {
    expect(
      classifyProbeFailure({
        status: 401,
        canLogin: false,
        loginEnabled: true,
      }),
    ).toBe("error");
    expect(
      classifyProbeFailure({
        status: 500,
        canLogin: true,
        loginEnabled: true,
      }),
    ).toBe("error");
  });
});

describe("authErrorText", () => {
  it("maps auth error codes to friendly messages", () => {
    expect(
      authErrorText(new FsrsCardsApiError(401, "invalid_credentials", "No.")),
    ).toBe("Email or password is incorrect.");
    expect(
      authErrorText(new FsrsCardsApiError(409, "email_taken", "No.")),
    ).toBe("An account with this email already exists.");
    expect(
      authErrorText(new FsrsCardsApiError(429, "rate_limited", "No.")),
    ).toBe("Too many attempts. Try again later.");
    expect(authErrorText(new Error("network"))).toBe(
      "Cannot reach the server. Try again.",
    );
  });
});
