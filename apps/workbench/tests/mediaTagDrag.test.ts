import { describe, expect, it } from "vitest";

import {
  MEDIA_TAG_DRAG_TYPE,
  hasMediaTagDrag,
  readMediaTagDrag,
  writeMediaTagDrag,
} from "../src/panels/media/mediaTagDrag";

function fakeTransfer() {
  const values = new Map<string, string>();
  return {
    types: [] as string[],
    effectAllowed: "none",
    setData(type: string, value: string) {
      values.set(type, value);
      this.types = [...values.keys()];
    },
    getData(type: string) {
      return values.get(type) ?? "";
    },
  };
}

describe("media tag drag payload", () => {
  it("round-trips selected media ids", () => {
    const transfer = fakeTransfer() as unknown as DataTransfer;
    writeMediaTagDrag(transfer, ["a", "b"]);
    expect(hasMediaTagDrag(transfer)).toBe(true);
    expect(readMediaTagDrag(transfer)).toEqual(["a", "b"]);
    expect(transfer.effectAllowed).toBe("copyMove");
  });

  it("ignores missing and malformed payloads", () => {
    const transfer = fakeTransfer() as unknown as DataTransfer;
    expect(readMediaTagDrag(transfer)).toBeNull();
    transfer.setData(MEDIA_TAG_DRAG_TYPE, "not json");
    expect(readMediaTagDrag(transfer)).toBeNull();
    transfer.setData(MEDIA_TAG_DRAG_TYPE, JSON.stringify({ a: 1 }));
    expect(readMediaTagDrag(transfer)).toBeNull();
  });
});
