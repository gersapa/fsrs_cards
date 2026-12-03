import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  beginPronunciationRequest,
  isPronunciationPlaying,
  isPronunciationRequestCurrent,
  playPronunciation,
  setPronunciationRate,
  stopPronunciation,
} from "../src/shell/pronunciationPlayback";

class FakeAudio {
  static instances: FakeAudio[] = [];

  playbackRate = 1;
  preservesPitch = false;
  paused = false;
  private readonly listeners = new Map<string, () => void>();

  constructor(readonly src: string) {
    FakeAudio.instances.push(this);
  }

  addEventListener(name: string, listener: () => void): void {
    this.listeners.set(name, listener);
  }

  async play(): Promise<void> {
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
  }
}

function audio(): Blob {
  return new Blob([new Uint8Array([1])]);
}

beforeEach(() => {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});

afterEach(() => {
  stopPronunciation();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("pronunciation playback ownership", () => {
  it("keeps another pane's audio when one pane stops", async () => {
    await playPronunciation(audio(), 1, "pane-a");

    stopPronunciation("pane-b");

    expect(isPronunciationPlaying("pane-a")).toBe(true);
    expect(FakeAudio.instances.at(-1)?.paused).toBe(false);
  });

  it("stops only the pane that owns the audio", async () => {
    await playPronunciation(audio(), 1, "pane-a");

    stopPronunciation("pane-a");

    expect(isPronunciationPlaying("pane-a")).toBe(false);
    expect(FakeAudio.instances.at(-1)?.paused).toBe(true);
  });

  it("invalidates an older request when a new gesture arrives", () => {
    const first = beginPronunciationRequest("pane-a");
    const second = beginPronunciationRequest("pane-b");

    expect(isPronunciationRequestCurrent("pane-a", first)).toBe(false);
    expect(isPronunciationRequestCurrent("pane-b", second)).toBe(true);
  });

  it("takes over the shared output when another pane speaks", async () => {
    await playPronunciation(audio(), 1, "pane-a");

    beginPronunciationRequest("pane-b");

    expect(isPronunciationPlaying("pane-a")).toBe(false);
    expect(FakeAudio.instances.at(-1)?.paused).toBe(true);
  });

  it("applies speed changes only to the owning pane", async () => {
    await playPronunciation(audio(), 1, "pane-a");

    setPronunciationRate(1.5, "pane-b");
    expect(FakeAudio.instances.at(-1)?.playbackRate).toBe(1);

    setPronunciationRate(1.5, "pane-a");
    expect(FakeAudio.instances.at(-1)?.playbackRate).toBe(1.5);
  });
});
