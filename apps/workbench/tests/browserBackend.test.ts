import { afterEach, describe, expect, it } from "vitest";

import { browserBackendInfo } from "../src/platform/browser";

const OVERRIDE = "__FSRS_API_BASE__";

function setOverride(value: unknown): void {
  (globalThis as Record<string, unknown>)[OVERRIDE] = value;
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>)[OVERRIDE];
});

describe("browser backend resolution", () => {
  it("prefers a loopback runtime override", () => {
    setOverride("http://127.0.0.1:8123");
    expect(
      browserBackendInfo({ VITE_API_BASE_URL: "http://example.test" }).baseUrl,
    ).toBe("http://127.0.0.1:8123");
  });

  it("ignores a non-loopback override", () => {
    setOverride("http://example.test");
    expect(browserBackendInfo({}).baseUrl).toBe("/api");
  });

  it("falls back to VITE_API_BASE_URL", () => {
    expect(
      browserBackendInfo({ VITE_API_BASE_URL: "http://example.test" }).baseUrl,
    ).toBe("http://example.test");
  });
});
