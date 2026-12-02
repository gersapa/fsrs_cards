/**
 * One shared audio element for pronunciation.
 *
 * Only one pane may speak at a time. Callers own the fetched blob; this module
 * owns the object URL and stops playback on demand.
 */

let currentAudio: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function release(): void {
  if (currentUrl !== null) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }
  currentAudio = null;
}

export function stopPronunciation(): void {
  const audio = currentAudio;
  if (audio === null && currentUrl === null) {
    return;
  }
  release();
  audio?.pause();
  notify();
}

export function isPronunciationPlaying(): boolean {
  return currentAudio !== null;
}

export function subscribePronunciationPlayback(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Play a synthesized WAV; rejects when the webview blocks playback. */
export async function playPronunciation(
  audio: Blob,
  rate: number,
): Promise<void> {
  stopPronunciation();
  const url = URL.createObjectURL(audio);
  const element = new Audio(url);
  currentUrl = url;
  currentAudio = element;
  element.playbackRate = rate;
  element.preservesPitch = true;
  const cleanup = () => {
    if (currentAudio === element) {
      release();
      notify();
    }
  };
  element.addEventListener("ended", cleanup, { once: true });
  element.addEventListener("error", cleanup, { once: true });
  notify();
  try {
    await element.play();
  } catch (error) {
    cleanup();
    throw error;
  }
}
