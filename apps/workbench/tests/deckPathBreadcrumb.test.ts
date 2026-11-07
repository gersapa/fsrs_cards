import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeckPathBreadcrumb } from "../src/shell/DeckPathBreadcrumb";

function render(path: string): string {
  return renderToStaticMarkup(createElement(DeckPathBreadcrumb, { path }));
}

describe("DeckPathBreadcrumb", () => {
  it("renders every segment with a decorative separator", () => {
    const html = render("USMLE::Step1::Cardiology");
    expect(html).toContain("USMLE");
    expect(html).toContain("Step1");
    expect(html).toContain("Cardiology");
    expect(html.match(/aria-hidden="true">›/g)).toHaveLength(2);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
  });

  it("keeps the full path in the title without colons", () => {
    expect(render("USMLE::Step1")).toContain('title="USMLE › Step1"');
    expect(render("USMLE::Step1")).not.toContain("::");
  });

  it("uses the collapsed segments for deep paths", () => {
    const html = render("Country::Estate::County::City::Ward");
    expect(html).toContain("Country");
    expect(html).toContain("…");
    expect(html).toContain("Ward");
    expect(html).not.toContain(">City<");
  });
});
