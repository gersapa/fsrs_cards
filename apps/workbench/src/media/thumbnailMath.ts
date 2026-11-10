/** Pure helpers for client-generated media thumbnails. */

export interface ThumbnailDimensions {
  width: number;
  height: number;
}

/** Fit an image into a square box without enlarging it. */
export function thumbnailSize(
  width: number,
  height: number,
  maxEdge = 192,
): ThumbnailDimensions {
  const edge = Math.max(1, Math.round(maxEdge));
  if (!(width > 0) || !(height > 0)) {
    return { width: edge, height: edge };
  }
  const scale = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Run async tasks with at most `limit` in flight, preserving result order. */
export async function runWithConcurrency<T>(
  tasks: readonly (() => Promise<T>)[],
  limit: number,
): Promise<T[]> {
  if (tasks.length === 0) {
    return [];
  }
  const results = new Array<T>(tasks.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(Math.round(limit), tasks.length)) },
    async () => {
      while (true) {
        const index = next;
        next += 1;
        if (index >= tasks.length) {
          return;
        }
        results[index] = await tasks[index]!();
      }
    },
  );
  await Promise.all(workers);
  return results;
}
