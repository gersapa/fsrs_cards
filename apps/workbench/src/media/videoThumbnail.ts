import { thumbnailSize } from "./thumbnailMath";

/** Video decoding is heavier than image decoding; cap parallel posters. */
const MAX_CONCURRENT_POSTERS = 2;

let active = 0;
const waiting: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENT_POSTERS) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
  active += 1;
}

function releaseSlot(): void {
  active = Math.max(0, active - 1);
  const next = waiting.shift();
  if (next !== undefined) {
    next();
  }
}

function waitFor(
  video: HTMLVideoElement,
  event: "loadeddata" | "seeked",
  timeoutMs: number,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Video ${event} timed out.`));
    }, timeoutMs);
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("The video could not be decoded."));
    };
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener("error", onError);
    }
    video.addEventListener(event, onEvent);
    video.addEventListener("error", onError);
  });
}

async function encodeFrame(
  video: HTMLVideoElement,
  maxEdge: number,
): Promise<Blob> {
  const width = video.videoWidth || 320;
  const height = video.videoHeight || 180;
  const size = thumbnailSize(width, height, maxEdge);
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Canvas is unavailable.");
    }
    context.drawImage(video, 0, 0, size.width, size.height);
    return await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
  }
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas is unavailable.");
  }
  context.drawImage(video, 0, 0, size.width, size.height);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) =>
        value === null
          ? reject(new Error("Thumbnail encoding failed."))
          : resolve(value),
      "image/webp",
      0.8,
    );
  });
}

/** Draw the first useful frame of a video blob into a poster image. */
export async function videoPoster(blob: Blob, maxEdge: number): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Video decoding is unavailable.");
  }
  await acquireSlot();
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await waitFor(video, "loadeddata", 15_000);
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const target = duration > 0 ? Math.min(0.5, duration * 0.1) : 0.1;
    if (Math.abs(video.currentTime - target) >= 0.01) {
      video.currentTime = target;
      await waitFor(video, "seeked", 10_000);
    }
    return await encodeFrame(video, maxEdge);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    releaseSlot();
  }
}
