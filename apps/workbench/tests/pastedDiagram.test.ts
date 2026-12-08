import { describe, expect, it } from "vitest";

import {
  extractPastedDiagrams,
  findSvgMarkup,
  normalizeSvgMarkup,
} from "../src/media/pastedDiagram";

const DIAGRAM =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 910 430">' +
  '<rect x="10" y="10" width="200" height="40"/>' +
  '<text x="20" y="40">Fed state</text>' +
  "</svg>";

function base64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

describe("findSvgMarkup", () => {
  it("finds an inline SVG inside clipboard HTML", () => {
    const found = findSvgMarkup(`<p>Explanation</p>${DIAGRAM}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("Fed state");
  });

  it("keeps nested SVG blocks in the same outer element", () => {
    const nested =
      '<svg viewBox="0 0 10 10"><svg viewBox="0 0 2 2"></svg></svg>';
    expect(findSvgMarkup(nested)).toEqual([nested]);
  });

  it("returns an empty list when no SVG is present", () => {
    expect(findSvgMarkup("<p>plain explanation</p>")).toEqual([]);
  });
});

describe("normalizeSvgMarkup", () => {
  it("uses the viewBox for explicit dimensions and adds a background", () => {
    const normalized = normalizeSvgMarkup(DIAGRAM);
    expect(normalized).not.toBeNull();
    expect(normalized?.width).toBe(910);
    expect(normalized?.height).toBe(430);
    expect(normalized?.markup).toContain('width="910"');
    expect(normalized?.markup).toContain('height="430"');
    expect(normalized?.markup).toContain('viewBox="0 0 910 430"');
    expect(normalized?.markup).toContain('fill="#ffffff"');
    expect(normalized?.markup).toContain(
      'xmlns="http://www.w3.org/2000/svg"',
    );
    expect(normalized?.markup.startsWith("<?xml")).toBe(true);
  });

  it("keeps explicit width and height when there is no viewBox", () => {
    const normalized = normalizeSvgMarkup(
      '<svg width="640" height="480"><rect width="10" height="10"/></svg>',
    );
    expect(normalized?.markup).toContain('width="640"');
    expect(normalized?.markup).toContain('height="480"');
    expect(normalized?.markup).toContain('viewBox="0 0 640 480"');
  });

  it("falls back to the viewBox for percentage dimensions", () => {
    const normalized = normalizeSvgMarkup(
      '<svg width="100%" height="100%" viewBox="0 0 320 240"></svg>',
    );
    expect(normalized?.markup).toContain('width="320"');
    expect(normalized?.markup).toContain('height="240"');
  });

  it("strips scripts, event handlers, and javascript URLs", () => {
    const normalized = normalizeSvgMarkup(
      '<svg width="64" height="64" onload="evil()">' +
        '<script>alert(1)</script><a href="javascript:evil()">x</a>' +
        "</svg>",
    );
    expect(normalized?.markup).not.toContain("<script");
    expect(normalized?.markup).not.toContain("onload");
    expect(normalized?.markup).not.toContain("javascript:");
  });

  it("rejects an SVG without a usable size", () => {
    expect(normalizeSvgMarkup("<svg></svg>")).toBeNull();
  });

  it("caps an oversized diagram to a safe edge", () => {
    const normalized = normalizeSvgMarkup(
      '<svg viewBox="0 0 10000 5000"></svg>',
    );
    expect(normalized?.markup).toContain('width="4096"');
    expect(normalized?.markup).toContain('height="2048"');
  });
});

describe("extractPastedDiagrams", () => {
  it("returns one SVG file for a copied diagram", () => {
    const result = extractPastedDiagrams(`<div>${DIAGRAM}</div>`);
    expect(result.status).toBe("ready");
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.type).toBe("image/svg+xml");
    expect(result.files[0]?.name).toBe("diagram.svg");
  });

  it("skips an icon-sized SVG that travels with the selection", () => {
    const icon = '<svg viewBox="0 0 16 16"><path d="M0 0"/></svg>';
    const result = extractPastedDiagrams(`${icon}${DIAGRAM}`);
    expect(result.status).toBe("ready");
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.type).toBe("image/svg+xml");
  });

  it("decodes a base64 SVG image", () => {
    const source = `data:image/svg+xml;base64,${base64(DIAGRAM)}`;
    const result = extractPastedDiagrams(`<img src="${source}">`);
    expect(result.status).toBe("ready");
    expect(result.files[0]?.type).toBe("image/svg+xml");
  });

  it("decodes a base64 PNG image", () => {
    const result = extractPastedDiagrams(
      '<img src="data:image/png;base64,aGVsbG8=">',
    );
    expect(result.status).toBe("ready");
    expect(result.files[0]?.type).toBe("image/png");
  });

  it("lets an icon-only selection fall through to text", () => {
    expect(
      extractPastedDiagrams('<svg viewBox="0 0 16 16"><path d="M0 0"/></svg>')
        .status,
    ).toBe("none");
  });

  it("reports no diagram for ordinary rich text", () => {
    expect(
      extractPastedDiagrams("<p><strong>No diagram here</strong></p>").status,
    ).toBe("none");
  });

  it("reports an unsupported diagram instead of pasting its markup", () => {
    expect(
      extractPastedDiagrams("<svg><g></g></svg>").status,
    ).toBe("unsupported");
  });
});
