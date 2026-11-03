import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("Tauri window drag/drop", () => {
  it("keeps native file-drop interception disabled for HTML5 drag and drop", () => {
    const config = JSON.parse(
      readFileSync(
        new URL("../../desktop/src-tauri/tauri.conf.json", import.meta.url),
        "utf8",
      ),
    ) as { app: { windows: Array<{ dragDropEnabled?: boolean }> } };

    expect(config.app.windows[0]?.dragDropEnabled).toBe(false);
  });
});
