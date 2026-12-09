import { useEffect } from "react";

export const CARD_BODY_HEIGHT_PROPERTY = "--review-card-body-height";

/**
 * Publish the visible card-body height on the body element so a back-side SVG
 * can fit the current Review surface. The body scrolls; its `clientHeight`
 * stays the visible height while the image changes `scrollHeight`, so this
 * cannot feed back into the measured value.
 */
export function useCardBodyHeightVar(element: HTMLElement | null): void {
  useEffect(() => {
    if (element === null) {
      return;
    }
    const apply = () => {
      const height = element.clientHeight;
      if (height > 0) {
        element.style.setProperty(CARD_BODY_HEIGHT_PROPERTY, `${height}px`);
      }
    };
    apply();
    if (typeof ResizeObserver === "undefined") {
      return () => {
        element.style.removeProperty(CARD_BODY_HEIGHT_PROPERTY);
      };
    }
    const observer = new ResizeObserver(apply);
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.style.removeProperty(CARD_BODY_HEIGHT_PROPERTY);
    };
  }, [element]);
}
