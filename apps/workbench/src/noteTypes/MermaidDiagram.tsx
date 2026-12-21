import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";

import { isSafeLinkUrl } from "./cardMarkdownPolicy";
import {
  mermaidErrorMessage,
  renderMermaidDiagram,
  type MermaidTone,
} from "./mermaidRender";
import styles from "./MermaidDiagram.module.css";

export interface MermaidDiagramProps {
  /** Raw fenced-block source, without the fence lines. */
  source: string;
  /** Link activation inside the SVG; CardMarkdown routes it like a card link. */
  onOpenLink?: (url: string) => void;
}

type RenderState =
  | { status: "pending" }
  | { status: "ready"; source: string; tone: MermaidTone; svg: string }
  | {
      status: "error";
      source: string;
      tone: MermaidTone;
      message: string;
    };

const RERENDER_DELAY_MS = 150;

let nextRenderId = 0;

function detectTone(doc: Document | null): MermaidTone {
  if (doc === null) {
    return "light";
  }
  const root = doc.documentElement;
  const dataTone = root.dataset.themeTone;
  if (dataTone === "dark" || dataTone === "light") {
    return dataTone;
  }
  const scheme = doc.defaultView?.getComputedStyle(root).colorScheme ?? "";
  if (scheme.includes("dark")) {
    return "dark";
  }
  if (scheme.includes("light")) {
    return "light";
  }
  return "light";
}

function initialTone(): MermaidTone {
  return detectTone(typeof document === "undefined" ? null : document);
}

/**
 * Renders one Mermaid fenced code block as SVG. On the server, during the
 * first client tick, and when the source cannot be parsed, the original code
 * block stays visible instead of losing the user's text.
 */
export const MermaidDiagram = memo(function MermaidDiagram({
  source,
  onOpenLink,
}: MermaidDiagramProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tone, setTone] = useState<MermaidTone>(initialTone);
  const [state, setState] = useState<RenderState>({ status: "pending" });
  const firstRenderRef = useRef(true);

  useEffect(() => {
    const root = containerRef.current;
    const doc =
      root?.ownerDocument ??
      (typeof document === "undefined" ? null : document);
    if (doc === null || typeof MutationObserver === "undefined") {
      return;
    }
    const html = doc.documentElement;
    const sync = () => setTone(detectTone(doc));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(html, {
      attributes: true,
      attributeFilter: ["data-theme", "data-theme-tone"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const delay = firstRenderRef.current ? 0 : RERENDER_DELAY_MS;
    firstRenderRef.current = false;
    const timer = setTimeout(() => {
      nextRenderId += 1;
      const id = `fsrs-mermaid-${String(nextRenderId)}`;
      void renderMermaidDiagram(source, { id, tone }).then(
        (svg) => {
          if (!cancelled) {
            setState({ status: "ready", source, tone, svg });
          }
        },
        (error: unknown) => {
          if (!cancelled) {
            setState({
              status: "error",
              source,
              tone,
              message: mermaidErrorMessage(error),
            });
          }
        },
      );
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [source, tone]);

  const handleLinkActivation = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const target = event.target;
      if (target === null || typeof target !== "object") {
        return;
      }
      const element = target as Element;
      if (typeof element.closest !== "function") {
        return;
      }
      const anchor = element.closest("a[href]");
      if (
        anchor === null ||
        containerRef.current?.contains(anchor) !== true
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const href = anchor.getAttribute("href");
      if (href !== null && isSafeLinkUrl(href)) {
        onOpenLink?.(href);
      }
    },
    [onOpenLink],
  );

  const currentError =
    state.status === "error" &&
    state.source === source &&
    state.tone === tone
      ? state.message
      : null;

  if (state.status === "ready") {
    return (
      <div
        ref={containerRef}
        className={`${styles.diagram} fsrs-mermaid`}
        data-mermaid-diagram=""
        data-mermaid-state="ready"
        data-inline-format-ignore=""
        onClick={handleLinkActivation}
        onAuxClick={handleLinkActivation}
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${styles.fallback} fsrs-mermaid`}
      data-mermaid-diagram=""
      data-mermaid-state={currentError === null ? "pending" : "error"}
      data-inline-format-ignore=""
    >
      {currentError === null ? null : (
        <div
          className={styles.error}
          role="status"
          data-mermaid-error=""
        >
          {currentError}
        </div>
      )}
      <pre>
        <code className="language-mermaid">{source}</code>
      </pre>
    </div>
  );
});
