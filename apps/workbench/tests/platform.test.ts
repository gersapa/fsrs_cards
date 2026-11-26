import { describe, expect, it } from "vitest";

import { createPanelServices } from "../src/app/services";
import type { PlatformAdapter } from "../src/platform";
import { browserBackendInfo } from "../src/platform/browser";
import { pickArchiveSetFiles } from "../src/platform/saveStream";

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
  saveBinaryResponse: async () => ({
    saved: true,
    fileName: "export.fsz",
  }),
  resolveArchiveSet: async () => null,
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

  it("keeps a build token only for a loopback backend", () => {
    expect(
      browserBackendInfo({
        VITE_API_BASE_URL: "https://app.example.com",
        VITE_API_TOKEN: "token-1",
      }),
    ).toEqual({
      status: "ready",
      baseUrl: "https://app.example.com",
      token: undefined,
    });
    expect(
      browserBackendInfo({
        VITE_API_BASE_URL: "http://127.0.0.1:8000",
        VITE_API_TOKEN: "token-1",
      }),
    ).toEqual({
      status: "ready",
      baseUrl: "http://127.0.0.1:8000",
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

describe("split-set folder resolution", () => {
  it("matches and orders the expected part names", async () => {
    const files = [
      new File(["2"], "cardiology.part02.fszd"),
      new File(["1"], "cardiology.part01.fszd"),
      new File(["x"], "unrelated.txt"),
    ];
    const original = (
      globalThis as unknown as { showDirectoryPicker?: unknown }
    ).showDirectoryPicker;
    (
      globalThis as unknown as {
        showDirectoryPicker: () => Promise<unknown>;
      }
    ).showDirectoryPicker = async () => ({
      async *values() {
        for (const file of files) {
          yield { getFile: async () => file };
        }
      },
    });
    try {
      const resolved = await pickArchiveSetFiles([
        "cardiology.part01.fszd",
        "cardiology.part02.fszd",
      ]);
      expect(resolved?.map((file) => file.name)).toEqual([
        "cardiology.part01.fszd",
        "cardiology.part02.fszd",
      ]);
    } finally {
      if (original === undefined) {
        delete (
          globalThis as unknown as { showDirectoryPicker?: unknown }
        ).showDirectoryPicker;
      } else {
        (
          globalThis as unknown as { showDirectoryPicker: unknown }
        ).showDirectoryPicker = original;
      }
    }
  });

  it("returns null when a part is missing", async () => {
    const original = (
      globalThis as unknown as { showDirectoryPicker?: unknown }
    ).showDirectoryPicker;
    (
      globalThis as unknown as {
        showDirectoryPicker: () => Promise<unknown>;
      }
    ).showDirectoryPicker = async () => ({
      async *values() {
        yield {
          getFile: async () =>
            new File(["1"], "cardiology.part01.fszd"),
        };
      },
    });
    try {
      expect(
        await pickArchiveSetFiles([
          "cardiology.part01.fszd",
          "cardiology.part02.fszd",
        ]),
      ).toBeNull();
    } finally {
      if (original === undefined) {
        delete (
          globalThis as unknown as { showDirectoryPicker?: unknown }
        ).showDirectoryPicker;
      } else {
        (
          globalThis as unknown as { showDirectoryPicker: unknown }
        ).showDirectoryPicker = original;
      }
    }
  });
});
