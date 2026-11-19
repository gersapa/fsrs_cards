import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  TRANSFER_TABS,
  TransferTabs,
  nextTabIndex,
  transferPanelId,
  transferTabId,
} from "../src/panels/transfer/TransferTabs";

describe("transfer tabs", () => {
  it("has exactly two top-level tabs: Import and Export", () => {
    expect(TRANSFER_TABS.map((tab) => tab.id)).toEqual(["import", "export"]);
    expect(TRANSFER_TABS.map((tab) => tab.label)).toEqual([
      "Import",
      "Export",
    ]);
    expect(transferTabId("import")).toBe("transfer-tab-import");
    expect(transferPanelId("export")).toBe("transfer-panel-export");
  });

  it("wraps keyboard navigation across the tab list", () => {
    expect(nextTabIndex(0, "ArrowRight", 2)).toBe(1);
    expect(nextTabIndex(1, "ArrowRight", 2)).toBe(0);
    expect(nextTabIndex(1, "ArrowLeft", 2)).toBe(0);
    expect(nextTabIndex(0, "ArrowLeft", 2)).toBe(1);
    expect(nextTabIndex(1, "Home", 2)).toBe(0);
    expect(nextTabIndex(0, "End", 2)).toBe(1);
    expect(nextTabIndex(0, "Enter", 2)).toBe(0);
  });

  it("renders an ARIA tab list with one selected tab", () => {
    const html = renderToStaticMarkup(
      createElement(TransferTabs, {
        active: "import",
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('data-testid="transfer-tab-import"');
    expect(html).toContain('data-testid="transfer-tab-export"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('aria-controls="transfer-panel-import"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('tabindex="-1"');
  });
});
