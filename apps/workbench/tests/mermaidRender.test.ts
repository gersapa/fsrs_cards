import { describe, expect, it } from "vitest";

import {
  mermaidErrorMessage,
  renderMermaidDiagram,
} from "../src/noteTypes/mermaidRender";

const SAMPLE = `flowchart TD
    A["Glycine + Succinyl-CoA"] -->|ALA synthase| B["δ-Aminolevulinic acid (ALA)"]
    B --> C["Porphobilinogen (PBG)"]
    C --> D["① Porphobilinogen deaminase"]
    D -.->|Deficiency| J["🔴 Acute intermittent porphyria<br/>↑ ALA and PBG<br/>Neurovisceral symptoms"]
    style D fill:#ffcdd2,stroke:#c62828,color:#8b0000
    style J fill:#ffebee,stroke:#c62828,color:#8b0000`;

describe("renderMermaidDiagram", () => {
  it(
    "renders the sample flowchart as sanitized SVG with labels and styles",
    async () => {
      const svg = await renderMermaidDiagram(SAMPLE, {
        id: "fsrs-test-sample",
        tone: "light",
      });

      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain('id="fsrs-test-sample"');
      expect(svg).toContain("Glycine + Succinyl-");
      expect(svg).toContain("δ-Aminolevulinic");
      expect(svg).toContain("↑ ALA and PBG");
      expect(svg).toContain("#ffcdd2");
      expect(svg).not.toContain("<script");
      expect(svg).not.toContain("<foreignObject");
    },
    15000,
  );

  it(
    "keeps scripts and javascript links out of diagram output",
    async () => {
      const svg = await renderMermaidDiagram(
        'flowchart TD\n A["<script>alert(1)</script>"] --> B\n' +
          'click A "javascript:alert(1)"',
        { id: "fsrs-test-unsafe", tone: "light" },
      );

      expect(svg).not.toContain("<script");
      expect(svg).not.toContain("javascript:");
      expect(svg).not.toMatch(/\son[a-z]+=/i);
    },
    15000,
  );

  it(
    "rejects source that is not a diagram",
    async () => {
      await expect(
        renderMermaidDiagram("not a diagram", {
          id: "fsrs-test-invalid",
          tone: "light",
        }),
      ).rejects.toThrow();
    },
    15000,
  );

  it(
    "renders the dark theme differently from the light theme",
    async () => {
      const light = await renderMermaidDiagram(SAMPLE, {
        id: "fsrs-test-tone-light",
        tone: "light",
      });
      const dark = await renderMermaidDiagram(SAMPLE, {
        id: "fsrs-test-tone-dark",
        tone: "dark",
      });

      expect(light).toContain("<svg");
      expect(dark).toContain("<svg");
      expect(dark).not.toBe(light);
    },
    15000,
  );

  it("reports the first line of a render error", () => {
    expect(
      mermaidErrorMessage(new Error("Syntax error in text\nmore detail")),
    ).toBe("Syntax error in text");
    expect(mermaidErrorMessage("boom")).toBe("boom");
  });
});
