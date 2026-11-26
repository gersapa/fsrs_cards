import { beforeEach, describe, expect, it, vi } from "vitest";

import { createPanelServices } from "../src/app/services";
import type { PlatformAdapter } from "../src/platform";
import { browserBackendInfo } from "../src/platform/browser";
import { pickArchiveSetFiles } from "../src/platform/saveStream";
import { EXPORT_CHUNK_BYTES, tauriPlatform } from "../src/platform/tauri";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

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

describe("desktop chunked binary export", () => {
  const options = {
    mime: "application/zip",
    description: "Archive",
    extension: "fsz",
  };
  const savePath = "C:\\exports\\library.fsz";

  interface ShellCall {
    command: string;
    args: Record<string, unknown>;
  }

  function streamResponse(parts: Uint8Array[]): Response {
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const part of parts) {
            controller.enqueue(part);
          }
          controller.close();
        },
      }),
    );
  }

  function mockShell(): ShellCall[] {
    const calls: ShellCall[] = [];
    invoke.mockImplementation(
      async (command: string, args: Record<string, unknown>) => {
        calls.push({ command, args });
        if (command === "save_binary_begin") {
          return savePath;
        }
        if (command === "save_binary_end") {
          return args.commit === true ? savePath : null;
        }
        return undefined;
      },
    );
    return calls;
  }

  beforeEach(() => {
    invoke.mockReset();
  });

  it("streams the body in fixed-size chunks and commits once", async () => {
    const calls = mockShell();
    const progress: number[] = [];
    const response = streamResponse([
      new Uint8Array(EXPORT_CHUNK_BYTES - 10),
      new Uint8Array(20),
    ]);

    const result = await tauriPlatform.saveBinaryResponse(
      response,
      "library.fsz",
      options,
      (bytes) => progress.push(bytes),
    );

    const chunkCalls = calls.filter(
      (call) => call.command === "save_binary_chunk",
    );
    expect(chunkCalls.map((call) => (call.args.chunk as number[]).length)).toEqual(
      [EXPORT_CHUNK_BYTES, 10],
    );
    expect(chunkCalls.map((call) => call.args.append)).toEqual([false, true]);
    expect(progress).toEqual([EXPORT_CHUNK_BYTES, EXPORT_CHUNK_BYTES + 10]);
    const end = calls[calls.length - 1]!;
    expect(end.command).toBe("save_binary_end");
    expect(end.args).toEqual({ path: savePath, commit: true });
    expect(result).toEqual({
      saved: true,
      fileName: "library.fsz",
      path: savePath,
      usedPicker: true,
    });
  });

  it("reports a cancelled save dialog without writing chunks", async () => {
    invoke.mockResolvedValue(null);

    const result = await tauriPlatform.saveBinaryResponse(
      streamResponse([new Uint8Array(4)]),
      "library.fsz",
      options,
    );

    expect(result).toEqual({
      saved: false,
      fileName: "library.fsz",
      usedPicker: true,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("save_binary_begin", expect.anything());
  });

  it("creates an empty destination for an empty body", async () => {
    const calls = mockShell();

    const result = await tauriPlatform.saveBinaryResponse(
      new Response(null),
      "empty.fsz",
      options,
    );

    const chunkCalls = calls.filter(
      (call) => call.command === "save_binary_chunk",
    );
    expect(chunkCalls).toHaveLength(1);
    expect(chunkCalls[0]!.args).toEqual({
      path: savePath,
      chunk: [],
      append: false,
    });
    expect(result.saved).toBe(true);
  });

  it("stops and deletes the partial file when the signal aborts", async () => {
    const calls = mockShell();
    const controller = new AbortController();

    await expect(
      tauriPlatform.saveBinaryResponse(
        streamResponse([new Uint8Array(EXPORT_CHUNK_BYTES + 5)]),
        "library.fsz",
        options,
        () => controller.abort(),
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(
      calls.filter((call) => call.command === "save_binary_chunk"),
    ).toHaveLength(1);
    const end = calls[calls.length - 1]!;
    expect(end.command).toBe("save_binary_end");
    expect(end.args).toEqual({ path: savePath, commit: false });
  });

  it("deletes the partial file when a chunk write fails", async () => {
    const calls: ShellCall[] = [];
    invoke.mockImplementation(
      async (command: string, args: Record<string, unknown>) => {
        calls.push({ command, args });
        if (command === "save_binary_begin") {
          return savePath;
        }
        if (command === "save_binary_chunk") {
          throw new Error("disk full");
        }
        return null;
      },
    );

    await expect(
      tauriPlatform.saveBinaryResponse(
        streamResponse([new Uint8Array(4)]),
        "library.fsz",
        options,
      ),
    ).rejects.toThrow("disk full");

    const end = calls[calls.length - 1]!;
    expect(end.command).toBe("save_binary_end");
    expect(end.args).toEqual({ path: savePath, commit: false });
  });

  it("does not open the dialog when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      tauriPlatform.saveBinaryResponse(
        streamResponse([]),
        "library.fsz",
        options,
        undefined,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(invoke).not.toHaveBeenCalled();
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
