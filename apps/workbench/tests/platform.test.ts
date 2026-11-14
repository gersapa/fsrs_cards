import { describe, expect, it } from "vitest";

import { createPanelServices } from "../src/app/services";
import type { PlatformAdapter } from "../src/platform";
import { browserBackendInfo } from "../src/platform/browser";

const platform: PlatformAdapter = {
  canLogin: true,
  canRestoreBackups: false,
  canManageBackupFiles: false,
  canManageProfiles: false,
  resolveBackend: async () => browserBackendInfo({}),
  restartBackend: async () => undefined,
  restoreBackup: async () => ({
    restored: false,
    backendRestarted: false,
    message: "not available",
  }),
  chooseBackupFolder: async () => null,
  chooseBackupFile: async () => null,
  saveTextFile: async () => ({ saved: true, fileName: "export.fsznt" }),
  listProfiles: async () => ({ activeProfileId: null, profiles: [] }),
  createProfile: async () => {
    throw new Error("not available");
  },
  switchProfile: async () => {
    throw new Error("not available");
  },
  showProfilePicker: async () => {
    throw new Error("not available");
  },
  syncProfileIdentity: async () => {
    throw new Error("not available");
  },
  deleteProfile: async () => {
    throw new Error("not available");
  },
  eraseProfile: async () => {
    throw new Error("not available");
  },
  renameInactiveProfile: async () => {
    throw new Error("not available");
  },
  forgetProfile: async () => {
    throw new Error("not available");
  },
  revealPath: async () => undefined,
  getSessionToken: () => null,
  setSessionToken: () => undefined,
  openExternal: async () => undefined,
  notify: async () => undefined,
};

describe("browserBackendInfo", () => {
  it("uses the dev proxy by default", () => {
    expect(browserBackendInfo({})).toEqual({
      status: "ready",
      baseUrl: "/api",
      token: undefined,
    });
  });

  it("honors a hosted or explicit base URL and token", () => {
    expect(
      browserBackendInfo({
        VITE_API_BASE_URL: "https://app.example.com",
        VITE_API_TOKEN: "token-1",
      }),
    ).toEqual({
      status: "ready",
      baseUrl: "https://app.example.com",
      token: "token-1",
    });
  });
});

describe("createPanelServices", () => {
  it("builds the client and keeps the platform adapter", () => {
    const services = createPanelServices(
      { baseUrl: "http://127.0.0.1:43123", token: "launch-token" },
      platform,
    );

    expect(services.platform).toBe(platform);
    expect(typeof services.client.listDecks).toBe("function");
    expect(services.events).toBeDefined();
  });
});
