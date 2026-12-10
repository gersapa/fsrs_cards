import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import {
  FIT_VIEW,
  MIN_ZOOM,
  MAX_ZOOM,
  clampView,
  fitSize,
  normalizeWheelDelta,
  panBy,
  pinchTransform,
  stepZoom,
  toggleZoomAtPoint,
  wheelZoomFactor,
  zoomAtPoint,
  type ImageView,
  type PinchStart,
  type Point,
  type Size,
} from "./imageZoom";
import styles from "./ZoomableImage.module.css";

export interface ZoomableImageProps {
  src: string;
  /** Absent for a remote picture rendered from a card link. */
  mediaId?: string;
  alt: string;
  title?: string;
  className?: string;
  /**
   * Ignore double-clicks for this long after mount. The inline image that
   * opened the viewer can deliver the second click to the new window; without
   * this it would immediately toggle the viewer to 2x.
   */
  suppressDoubleClickMs?: number;
}

interface DragStart {
  pointerId: number;
  start: Point;
  view: ImageView;
}

interface PinchState {
  start: PinchStart;
  pointerIds: [number, number];
}

function midpoint(left: Point, right: Point): Point {
  return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
}

function distanceBetween(left: Point, right: Point): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

/**
 * A fitted image with Ctrl/Cmd-wheel zoom, pointer pinch, drag-to-pan when
 * zoomed, keyboard zoom, and a small toolbar. It owns no media lookup; the
 * caller renders it once the image blob URL is ready.
 */
export function ZoomableImage({
  src,
  mediaId,
  alt,
  title,
  className,
  suppressDoubleClickMs,
}: ZoomableImageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const naturalRef = useRef<Size | null>(null);
  const viewportSizeRef = useRef<Size>({ width: 0, height: 0 });
  const viewRef = useRef<ImageView>(FIT_VIEW);
  const rectRef = useRef<DOMRect | null>(null);
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const dragRef = useRef<DragStart | null>(null);
  const pinchRef = useRef<PinchState | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingViewRef = useRef<ImageView | null>(null);
  const suppressDoubleClickUntilRef = useRef(0);

  const [natural, setNatural] = useState<Size | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<ImageView>(FIT_VIEW);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState(false);
  const hintId = useId();

  const commit = useCallback((next: ImageView) => {
    const current = viewRef.current;
    if (
      current.zoom === next.zoom &&
      current.panX === next.panX &&
      current.panY === next.panY
    ) {
      return;
    }
    viewRef.current = next;
    setView(next);
  }, []);

  const schedule = useCallback(
    (next: ImageView) => {
      pendingViewRef.current = next;
      if (frameRef.current !== null) {
        return;
      }
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        const pending = pendingViewRef.current;
        pendingViewRef.current = null;
        if (pending) {
          commit(pending);
        }
      });
    },
    [commit],
  );

  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    suppressDoubleClickUntilRef.current =
      suppressDoubleClickMs !== undefined && suppressDoubleClickMs > 0
        ? Date.now() + suppressDoubleClickMs
        : 0;
  }, [suppressDoubleClickMs]);

  const handleLoad = useCallback((image: HTMLImageElement) => {
    const size = {
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
    if (!(size.width > 0) || !(size.height > 0)) {
      setFailed(true);
      return;
    }
    naturalRef.current = size;
    setNatural(size);
    setFailed(false);
    viewRef.current = FIT_VIEW;
    setView(FIT_VIEW);
  }, []);

  const attachImage = useCallback(
    (image: HTMLImageElement | null) => {
      imageRef.current = image;
      if (image && image.complete && image.naturalWidth > 0) {
        handleLoad(image);
      }
    },
    [handleLoad],
  );

  // A new source starts fitted.
  useEffect(() => {
    naturalRef.current = null;
    setNatural(null);
    setFailed(false);
    viewRef.current = FIT_VIEW;
    setView(FIT_VIEW);
  }, [src]);

  // Focus the image itself so the keyboard shortcuts work as soon as the
  // viewer opens (the FloatingWindow focuses its section on mount).
  useEffect(() => {
    const owner = viewportRef.current?.ownerDocument.defaultView ?? window;
    const handle = owner.requestAnimationFrame(() => {
      rootRef.current?.focus({ preventScroll: true });
    });
    return () => owner.cancelAnimationFrame(handle);
  }, []);

  // Measure the viewport; keep the zoom and re-clamp the pan on resize.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const update = () => {
      const next = {
        width: element.clientWidth,
        height: element.clientHeight,
      };
      viewportSizeRef.current = next;
      setViewport(next);
      const image = naturalRef.current;
      if (image) {
        commit(clampView(viewRef.current, fitSize(image, next), next));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [commit]);

  // Ctrl/Cmd+wheel zooms at the pointer; a plain wheel pans once zoomed.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      const image = naturalRef.current;
      const size = viewportSizeRef.current;
      if (!image || size.width <= 0 || size.height <= 0) {
        return;
      }
      const fit = fitSize(image, size);
      const rect = element.getBoundingClientRect();
      const pointer = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const factor = wheelZoomFactor(
          event.deltaY,
          event.deltaMode,
          size.height,
        );
        schedule(
          zoomAtPoint(
            viewRef.current,
            viewRef.current.zoom * factor,
            pointer,
            size,
            fit,
          ),
        );
        return;
      }
      if (viewRef.current.zoom > 1) {
        event.preventDefault();
        const dx = normalizeWheelDelta(event.deltaX, event.deltaMode, size.height);
        const dy = normalizeWheelDelta(event.deltaY, event.deltaMode, size.height);
        schedule(
          panBy(viewRef.current, -dx, -dy, size, fit),
        );
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [schedule]);

  // Ctrl/Cmd + plus/minus/zero. Escape is deliberately untouched: the
  // FloatingWindow stack owns it.
  useEffect(() => {
    const element = rootRef.current;
    if (!element) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.repeat) {
        return;
      }
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      const image = naturalRef.current;
      const size = viewportSizeRef.current;
      if (!image || size.width <= 0 || size.height <= 0) {
        return;
      }
      const fit = fitSize(image, size);
      if (event.key === "+" || event.key === "=" || event.key === "Add") {
        event.preventDefault();
        event.stopPropagation();
        schedule(stepZoom(viewRef.current, 1, size, fit));
      } else if (
        event.key === "-" ||
        event.key === "_" ||
        event.key === "Subtract"
      ) {
        event.preventDefault();
        event.stopPropagation();
        schedule(stepZoom(viewRef.current, -1, size, fit));
      } else if (event.key === "0") {
        event.preventDefault();
        event.stopPropagation();
        schedule(FIT_VIEW);
      }
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, [schedule]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    const element = viewportRef.current;
    if (!element) {
      return;
    }
    rootRef.current?.focus({ preventScroll: true });
    const rect = element.getBoundingClientRect();
    rectRef.current = rect;
    const point = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    pointersRef.current.set(event.pointerId, point);
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-released pointers may refuse capture.
    }
    if (pointersRef.current.size === 1) {
      dragRef.current = {
        pointerId: event.pointerId,
        start: point,
        view: viewRef.current,
      };
      pinchRef.current = null;
      setDragging(viewRef.current.zoom > 1);
    } else if (pointersRef.current.size === 2) {
      const entries = [...pointersRef.current.entries()];
      const left = entries[0]!;
      const right = entries[1]!;
      pinchRef.current = {
        start: {
          view: viewRef.current,
          center: midpoint(left[1], right[1]),
          distance: distanceBetween(left[1], right[1]),
        },
        pointerIds: [left[0], right[0]],
      };
      dragRef.current = null;
      setDragging(false);
    }
    event.preventDefault();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = rectRef.current;
    if (!rect || !pointersRef.current.has(event.pointerId)) {
      return;
    }
    const image = naturalRef.current;
    const size = viewportSizeRef.current;
    if (!image || size.width <= 0 || size.height <= 0) {
      return;
    }
    const fit = fitSize(image, size);
    const point = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    pointersRef.current.set(event.pointerId, point);
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const left = pointersRef.current.get(pinch.pointerIds[0]);
      const right = pointersRef.current.get(pinch.pointerIds[1]);
      if (left && right) {
        schedule(
          pinchTransform(
            pinch.start,
            midpoint(left, right),
            distanceBetween(left, right),
            size,
            fit,
          ),
        );
      }
      event.preventDefault();
      return;
    }
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId && viewRef.current.zoom > 1) {
      schedule(
        clampView(
          {
            zoom: drag.view.zoom,
            panX: drag.view.panX + (point.x - drag.start.x),
            panY: drag.view.panY + (point.y - drag.start.y),
          },
          fit,
          size,
        ),
      );
      event.preventDefault();
    }
  };

  const releasePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
    }
    if (pinchRef.current?.pointerIds.includes(event.pointerId)) {
      pinchRef.current = null;
    }
    const remaining = [...pointersRef.current.entries()];
    if (remaining.length === 1) {
      const [pointerId, point] = remaining[0]!;
      dragRef.current = {
        pointerId,
        start: point,
        view: viewRef.current,
      };
    }
    if (remaining.length === 0) {
      setDragging(false);
    }
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer may already be released or never captured.
    }
  };

  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressDoubleClickUntilRef.current) {
      event.preventDefault();
      return;
    }
    const rect = viewportRef.current?.getBoundingClientRect();
    const image = naturalRef.current;
    const size = viewportSizeRef.current;
    if (!rect || !image || size.width <= 0 || size.height <= 0) {
      return;
    }
    event.preventDefault();
    const fit = fitSize(image, size);
    schedule(
      toggleZoomAtPoint(
        viewRef.current,
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        size,
        fit,
      ),
    );
  };

  const fit = natural ? fitSize(natural, viewport) : null;
  const zoomed = view.zoom > 1.001;
  const imageElement = (
    <img
      ref={attachImage}
      src={src}
      alt={alt}
      title={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={fit ? styles.image : styles.loadingImage}
      data-media-id={mediaId}
      data-media-kind="image"
      draggable={false}
      onLoad={(event) => handleLoad(event.currentTarget)}
      onError={() => setFailed(true)}
    />
  );

  if (failed) {
    return (
      <div
        ref={rootRef}
        className={[styles.root, className].filter(Boolean).join(" ")}
        data-testid="zoomable-image"
        data-image-zoom="true"
        role="group"
        tabIndex={0}
        aria-label={alt ? `Image viewer: ${alt}` : "Image viewer"}
      >
        <span className={styles.missing}>[{alt || "image"}]</span>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={[styles.root, className].filter(Boolean).join(" ")}
      data-testid="zoomable-image"
      data-image-zoom="true"
      data-zoom={view.zoom.toFixed(3)}
      data-pan-x={view.panX.toFixed(1)}
      data-pan-y={view.panY.toFixed(1)}
      role="group"
      tabIndex={0}
      aria-label={alt ? `Image viewer: ${alt}` : "Image viewer"}
      aria-describedby={hintId}
      aria-keyshortcuts="Control+= Control+- Control+0 Meta+= Meta+- Meta+0"
    >
      <span id={hintId} className={styles.srOnly}>
        Use Control or Command plus, minus, and zero to zoom. Drag to pan when
        zoomed. Two-finger pinch also zooms.
      </span>
      <div
        ref={viewportRef}
        className={styles.viewport}
        data-zoomed={zoomed ? "true" : "false"}
        data-dragging={dragging ? "true" : "false"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={releasePointer}
        onPointerCancel={releasePointer}
        onLostPointerCapture={releasePointer}
        onDoubleClick={onDoubleClick}
      >
        <div className={styles.center}>
          {fit ? (
            <div
              className={styles.stage}
              data-testid="zoomable-image-stage"
              style={{
                width: `${fit.width}px`,
                height: `${fit.height}px`,
                transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
              }}
            >
              {imageElement}
            </div>
          ) : (
            imageElement
          )}
        </div>
      </div>
      <div
        className={styles.toolbar}
        role="toolbar"
        aria-label="Image zoom"
        data-zoom-toolbar="true"
      >
        <button
          className={styles.tool}
          type="button"
          aria-label="Zoom out"
          disabled={view.zoom <= MIN_ZOOM + 0.001}
          onClick={() =>
            fit && commit(stepZoom(viewRef.current, -1, viewport, fit))
          }
        >
          −
        </button>
        <output
          className={styles.level}
          data-testid="zoom-level"
          aria-live="polite"
          aria-label="Zoom level"
        >
          {Math.round(view.zoom * 100)}%
        </output>
        <button
          className={styles.tool}
          type="button"
          aria-label="Zoom in"
          disabled={view.zoom >= MAX_ZOOM - 0.001}
          onClick={() =>
            fit && commit(stepZoom(viewRef.current, 1, viewport, fit))
          }
        >
          +
        </button>
        <button
          className={styles.fit}
          type="button"
          aria-label="Reset zoom"
          disabled={!zoomed}
          onClick={() => commit(FIT_VIEW)}
        >
          Fit
        </button>
      </div>
    </div>
  );
}
