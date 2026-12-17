/** Stream a binary response into a user-picked file. */
import { downloadBlob } from "./download";

interface WritableLike {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

interface FileHandleLike {
  name: string;
  createWritable(): Promise<WritableLike>;
}

type SaveFilePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileHandleLike>;

export interface SaveStreamOptions {
  mime: string;
  description: string;
  extension: string;
}

export interface SaveStreamResult {
  saved: boolean;
  fileName: string;
  usedPicker: boolean;
}

export interface SaveTarget {
  handle: FileHandleLike | null;
  cancelled: boolean;
}

/**
 * Ask for a save target while the click still counts as a user gesture. Call
 * this before a long request; `showSaveFilePicker` must run in the gesture.
 */
export async function pickSaveTarget(
  suggestedName: string,
  options: SaveStreamOptions,
): Promise<SaveTarget> {
  const picker = (
    globalThis as unknown as { showSaveFilePicker?: SaveFilePicker }
  ).showSaveFilePicker;
  if (typeof picker !== "function") {
    return { handle: null, cancelled: false };
  }
  try {
    return {
      handle: await picker({
        suggestedName,
        types: [
          {
            description: options.description,
            accept: { [options.mime]: [`.${options.extension}`] },
          },
        ],
      }),
      cancelled: false,
    };
  } catch (error) {
    if (isAbort(error)) {
      return { handle: null, cancelled: true };
    }
    throw error;
  }
}

/** Write a response body into a target obtained from `pickSaveTarget`. */
export async function writeResponseToTarget(
  handle: FileHandleLike,
  response: Response,
  onProgress?: (bytes: number) => void,
): Promise<void> {
  const writable = await handle.createWritable();
  let written = 0;
  try {
    const body = response.body;
    if (body === null) {
      const buffer = await response.arrayBuffer();
      await writable.write(buffer);
      onProgress?.(buffer.byteLength);
    } else {
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value !== undefined) {
          await writable.write(value);
          written += value.byteLength;
          onProgress?.(written);
        }
      }
    }
    await writable.close();
  } catch (error) {
    try {
      await writable.abort(error);
    } catch {
      // The writable may already be closed or aborted.
    }
    throw error;
  }
}

function isAbort(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/** Ask for a folder and return its files, or null when the user cancels. */
export async function pickDirectoryFiles(): Promise<File[] | null> {
  const directoryPicker = (
    globalThis as unknown as {
      showDirectoryPicker?: () => Promise<{
        values(): AsyncIterable<{ getFile(): Promise<File> }>;
      }>;
    }
  ).showDirectoryPicker;
  if (typeof directoryPicker === "function") {
    try {
      const directory = await directoryPicker();
      const files: File[] = [];
      for await (const handle of directory.values()) {
        files.push(await handle.getFile());
      }
      return files;
    } catch (error) {
      if (isAbort(error)) {
        return null;
      }
      throw error;
    }
  }
  if (typeof document === "undefined") {
    return null;
  }
  return new Promise<File[] | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.style.display = "none";
    input.addEventListener("change", () => {
      const files = input.files ? Array.from(input.files) : [];
      input.remove();
      resolve(files.length > 0 ? files : null);
    });
    input.addEventListener("cancel", () => {
      input.remove();
      resolve(null);
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Pick a folder and match the expected split-set part names in order. */
export async function pickArchiveSetFiles(
  expectedNames: string[],
): Promise<File[] | null> {
  const files = await pickDirectoryFiles();
  if (files === null) {
    return null;
  }
  const byName = new Map(files.map((file) => [file.name, file]));
  const matched = expectedNames.map((name) => byName.get(name));
  if (matched.some((file) => file === undefined)) {
    return null;
  }
  return matched as File[];
}

/**
 * Writes the response body in chunks to a Chromium save picker. Falls back to
 * a normal Blob download when the File System Access API is unavailable.
 */
function abortError(): Error {
  return typeof DOMException === "function"
    ? new DOMException("The operation was aborted.", "AbortError")
    : Object.assign(new Error("The operation was aborted."), {
        name: "AbortError",
      });
}

/** Read the whole body while honouring an abort signal. */
async function readBlob(
  response: Response,
  signal: AbortSignal | undefined,
): Promise<Blob> {
  if (signal === undefined) {
    return response.blob();
  }
  if (signal.aborted) {
    throw abortError();
  }
  if (response.body === null) {
    const blob = await response.blob();
    if (signal.aborted) {
      throw abortError();
    }
    return blob;
  }
  const reader = response.body.getReader();
  const onAbort = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const chunks: BlobPart[] = [];
    for (;;) {
      if (signal.aborted) {
        throw abortError();
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value !== undefined) {
        chunks.push(value as BlobPart);
      }
    }
    if (signal.aborted) {
      throw abortError();
    }
    return new Blob(chunks, {
      type: response.headers.get("content-type") ?? "",
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export async function saveResponseToFile(
  response: Response,
  suggestedName: string,
  options: SaveStreamOptions,
  onProgress?: (bytes: number) => void,
  signal?: AbortSignal,
): Promise<SaveStreamResult> {
  if (signal?.aborted) {
    throw abortError();
  }
  const picker = (
    globalThis as unknown as { showSaveFilePicker?: SaveFilePicker }
  ).showSaveFilePicker;
  if (typeof picker !== "function") {
    const blob = await readBlob(response, signal);
    if (signal?.aborted) {
      throw abortError();
    }
    downloadBlob(suggestedName, blob);
    return { saved: true, fileName: suggestedName, usedPicker: false };
  }

  let handle: FileHandleLike;
  try {
    handle = await picker({
      suggestedName,
      types: [
        {
          description: options.description,
          accept: { [options.mime]: [`.${options.extension}`] },
        },
      ],
    });
  } catch (error) {
    if (isAbort(error)) {
      return { saved: false, fileName: suggestedName, usedPicker: true };
    }
    throw error;
  }

  if (signal?.aborted) {
    return { saved: false, fileName: suggestedName, usedPicker: true };
  }
  const writable = await handle.createWritable();
  let written = 0;
  let reader: { cancel(): Promise<void> } | null = null;
  const onAbort = (): void => {
    void reader?.cancel().catch(() => undefined);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const body = response.body;
    if (body === null) {
      const buffer = await response.arrayBuffer();
      if (signal?.aborted) {
        throw abortError();
      }
      await writable.write(buffer);
      written = buffer.byteLength;
      onProgress?.(written);
    } else {
      const bodyReader = body.getReader();
      reader = bodyReader;
      for (;;) {
        if (signal?.aborted) {
          throw abortError();
        }
        const { done, value } = await bodyReader.read();
        if (signal?.aborted) {
          throw abortError();
        }
        if (done) {
          break;
        }
        if (value !== undefined) {
          await writable.write(value);
          written += value.byteLength;
          onProgress?.(written);
        }
      }
    }
    await writable.close();
  } catch (error) {
    try {
      await writable.abort(error);
    } catch {
      // The writable may already be closed or aborted.
    }
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  return {
    saved: true,
    fileName: handle.name || suggestedName,
    usedPicker: true,
  };
}
