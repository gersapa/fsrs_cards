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
  clampView,
  cycleZoomAtPoint,
  fitScale,
  fitSize,
  fitView,
  zoomBounds,
  normalizeWheelDelta,
  panBy,
  pinchTransform,
  stepZoom,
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
   * this it would immediately step the new viewer's zoom.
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

const ZOOM_EPSILON = 0.001;
const FIT_PAN_EPSILON = 0.01;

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
 *
 * `view === null` means "fitted": the image tracks the viewport size and
 * re-fits on resize. Any zoom or pan stores an explicit natural-scale view.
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
  const viewRef = useRef<ImageView | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const dragRef = useRef<DragStart | null>(null);
  const pinchRef = useRef<PinchState | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingViewRef = useRef<{ view: ImageView | null } | null>(null);
  const suppressDoubleClickUntilRef = useRef(0);

  const [natural, setNatural] = useState<Size | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<ImageView | null>(null);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState(false);
  const hintId = useId();

  const currentView = useCallback((): ImageView => {
    if (viewRef.current) {
      return viewRef.current;
    }
    const image = naturalRef.current;
    const size = viewportSizeRef.current;
    return image ? fitView(image, size) : FIT_VIEW;
  }, []);

  const commit = useCallback((next: ImageView | null) => {
    const current = viewRef.current;
    if (next === null) {
      if (current === null) {
        return;
      }
      viewRef.current = null;
      setView(null);
      return;
    }
    const image = naturalRef.current;
    const size = viewportSizeRef.current;
    const clamped = image
      ? clampView(next, image, size)
      : { zoom: next.zoom, panX: next.panX, panY: next.panY };
    const fitted = image ? fitView(image, size) : FIT_VIEW;
    const normalized =
      image &&
      Math.abs(clamped.zoom - fitted.zoom) <= ZOOM_EPSILON &&
      Math.abs(clamped.panX) <= FIT_PAN_EPSILON &&
      Math.abs(clamped.panY) <= FIT_PAN_EPSILON
        ? null
        : clamped;
    if (normalized === null) {
      if (current === null) {
        return;
      }
      viewRef.current = null;
      setView(null);
      return;
    }
    if (
      current &&
      current.zoom === normalized.zoom &&
      current.panX === normalized.panX &&
      current.panY === normalized.panY
    ) {
      return;
    }
    viewRef.current = normalized;
    setView(normalized);
  }, []);

  const schedule = useCallback(
    (next: ImageView | null) => {
      pendingViewRef.current = { view: next };
      if (frameRef.current !== null) {
        return;
      }
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        const pending = pendingViewRef.current;
        pendingViewRef.current = null;
        if (pending) {
          commit(pending.view);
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
    viewRef.current = null;
    setView(null);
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
    viewRef.current = null;
    setView(null);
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

  // Measure the viewport; a fitted image re-fits automatically (view is null),
  // an explicit view keeps its natural scale and re-clamps its pan on resize.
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
      const current = viewRef.current;
      if (image && current) {
        commit(clampView(current, image, next));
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
      const current = currentView();
      const fitZoom = fitScale(image, size);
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
            current,
            current.zoom * factor,
            pointer,
            size,
            image,
          ),
        );
        return;
      }
      if (current.zoom > fitZoom + ZOOM_EPSILON) {
        event.preventDefault();
        const dx = normalizeWheelDelta(event.deltaX, event.deltaMode, size.height);
        const dy = normalizeWheelDelta(event.deltaY, event.deltaMode, size.height);
        schedule(panBy(current, -dx, -dy, size, image));
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [currentView, schedule]);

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
      if (event.key === "+" || event.key === "=" || event.key === "Add") {
        event.preventDefault();
        event.stopPropagation();
        schedule(stepZoom(currentView(), 1, size, image));
      } else if (
        event.key === "-" ||
        event.key === "_" ||
        event.key === "Subtract"
      ) {
        event.preventDefault();
        event.stopPropagation();
        schedule(stepZoom(currentView(), -1, size, image));
      } else if (event.key === "0") {
        event.preventDefault();
        event.stopPropagation();
        schedule(null);
      }
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, [currentView, schedule]);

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
    const current = currentView();
    const image = naturalRef.current;
    const size = viewportSizeRef.current;
    const pannable =
      image !== null &&
      current.zoom > fitScale(image, size) + ZOOM_EPSILON;
    if (pointersRef.current.size === 1) {
      dragRef.current = {
        pointerId: event.pointerId,
        start: point,
        view: current,
      };
      pinchRef.current = null;
      setDragging(pannable);
    } else if (pointersRef.current.size === 2) {
      const entries = [...pointersRef.current.entries()];
      const left = entries[0]!;
      const right = entries[1]!;
      pinchRef.current = {
        start: {
          view: current,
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
            image,
          ),
        );
      }
      event.preventDefault();
      return;
    }
    const drag = dragRef.current;
    const pannable =
      currentView().zoom > fitScale(image, size) + ZOOM_EPSILON;
    if (drag && drag.pointerId === event.pointerId && pannable) {
      schedule(
        clampView(
          {
            zoom: drag.view.zoom,
            panX: drag.view.panX + (point.x - drag.start.x),
            panY: drag.view.panY + (point.y - drag.start.y),
          },
          image,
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
        view: currentView(),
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
    schedule(
      cycleZoomAtPoint(
        currentView(),
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        size,
        image,
      ),
    );
  };

  const fit = natural ? fitSize(natural, viewport) : null;
  const fitZoom = natural ? fitScale(natural, viewport) : 0;
  const shownView: ImageView =
    view ?? (natural && fitZoom > 0 ? fitView(natural, viewport) : FIT_VIEW);
  const bounds = natural ? zoomBounds(natural, viewport) : null;
  const zoomed = fitZoom > 0 && shownView.zoom > fitZoom + ZOOM_EPSILON;
  const relativeScale = fitZoom > 0 ? shownView.zoom / fitZoom : 1;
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
      data-zoom={shownView.zoom.toFixed(3)}
      data-pan-x={shownView.panX.toFixed(1)}
      data-pan-y={shownView.panY.toFixed(1)}
      role="group"
      tabIndex={0}
      aria-label={alt ? `Image viewer: ${alt}` : "Image viewer"}
      aria-describedby={hintId}
      aria-keyshortcuts="Control+= Control+- Control+0 Meta+= Meta+- Meta+0"
    >
      <span id={hintId} className={styles.srOnly}>
        Use Control or Command plus, minus, and zero to zoom. Drag to pan when
        zoomed. Double-click to cycle fit, 100%, 150%, and 200%. Two-finger
        pinch also zooms.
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
                transform: `translate(${shownView.panX}px, ${shownView.panY}px) scale(${relativeScale})`,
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
          disabled={!bounds || shownView.zoom <= bounds.min + ZOOM_EPSILON}
          onClick={() =>
            natural &&
            commit(stepZoom(currentView(), -1, viewportSizeRef.current, natural))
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
          {Math.round(shownView.zoom * 100)}%
        </output>
        <button
          className={styles.tool}
          type="button"
          aria-label="Zoom in"
          disabled={!bounds || shownView.zoom >= bounds.max - ZOOM_EPSILON}
          onClick={() =>
            natural &&
            commit(stepZoom(currentView(), 1, viewportSizeRef.current, natural))
          }
        >
          +
        </button>
        <button
          className={styles.fit}
          type="button"
          aria-label="Reset zoom"
          disabled={view === null}
          onClick={() => commit(null)}
        >
          Fit
        </button>
      </div>
    </div>
  );
}
