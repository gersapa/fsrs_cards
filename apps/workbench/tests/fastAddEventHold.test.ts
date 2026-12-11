import { describe, expect, it } from "vitest";

import { WorkbenchEventBus } from "../src/shell/events";
import { HeldEventBus } from "../src/shell/heldEvents";

function setup() {
  const bus = new WorkbenchEventBus();
  const notes: string[] = [];
  const cards: Array<{ source?: string }> = [];
  const media: Array<{ mediaIds: string[]; deleted: boolean }> = [];
  const hints: Array<string | null> = [];
  bus.on("note.saved", ({ noteId }) => notes.push(noteId));
  bus.on("cards.changed", (payload) => cards.push(payload));
  bus.on("media.changed", (payload) => media.push(payload));
  bus.on("status.hint", ({ text }) => hints.push(text));
  return { bus, held: new HeldEventBus(bus), notes, cards, media, hints };
}

describe("HeldEventBus", () => {
  it("passes everything through when not holding", () => {
    const { held, notes, cards } = setup();
    held.emit("note.saved", { noteId: "n1" });
    held.emit("cards.changed", {});
    expect(notes).toEqual(["n1"]);
    expect(cards).toEqual([{}]);
  });

  it("buffers refresh events and releases the coalesced copy", () => {
    const { held, notes, cards, media, hints } = setup();
    held.hold();
    held.emit("note.saved", { noteId: "n1" });
    held.emit("note.saved", { noteId: "n2" });
    held.emit("cards.changed", {});
    held.emit("cards.changed", {});
    held.emit("media.changed", { mediaIds: ["m1"], deleted: false });
    held.emit("media.changed", { mediaIds: ["m2"], deleted: false });
    held.emit("status.hint", { text: "Uploading" });

    // Only the non-refresh event escaped while held.
    expect(notes).toEqual([]);
    expect(cards).toEqual([]);
    expect(media).toEqual([]);
    expect(hints).toEqual(["Uploading"]);

    held.release();
    expect(notes).toEqual(["n1", "n2"]);
    expect(cards).toEqual([{ source: "capture" }]);
    expect(media).toEqual([{ mediaIds: ["m1", "m2"], deleted: false }]);
  });

  it("does not publish anything when released without a save", () => {
    const { held, notes, cards, media } = setup();
    held.hold();
    held.release();
    expect(notes).toEqual([]);
    expect(cards).toEqual([]);
    expect(media).toEqual([]);
  });

  it("releasing twice is a no-op", () => {
    const { held, cards } = setup();
    held.hold();
    held.emit("cards.changed", {});
    held.release();
    held.release();
    expect(cards).toEqual([{ source: "capture" }]);
  });

  it("starts a fresh buffer on the next hold", () => {
    const { held, notes } = setup();
    held.hold();
    held.emit("note.saved", { noteId: "n1" });
    held.release();
    held.hold();
    held.release();
    expect(notes).toEqual(["n1"]);
  });
});
