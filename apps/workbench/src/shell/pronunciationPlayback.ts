/**
 * One shared audio element for pronunciation.
 *
 * Only one pane may speak at a time. Callers own the fetched blob; this module
 * owns the object URL and stops playback on demand.
 */

let currentAudio: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
let currentOwner: string | null = null;
let requestToken = 0;
let requestOwner: string | null = null;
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
  currentOwner = null;
}

function stopAudio(): void {
  const audio = currentAudio;
  if (audio === null && currentUrl === null) {
    currentOwner = null;
    return;
  }
  release();
  audio?.pause();
  notify();
}

/**
 * Claim the shared output for a new utterance. Any older request, from this
 * pane or another one, can no longer play when it finishes.
 */
export function beginPronunciationRequest(owner: string): number {
  requestToken += 1;
  requestOwner = owner;
  stopAudio();
  return requestToken;
}

/** Whether a fetched utterance still belongs to the latest gesture. */
export function isPronunciationRequestCurrent(
  owner: string,
  token: number,
): boolean {
  return requestOwner === owner && requestToken === token;
}

/**
 * Stop playback and the in-flight request for one owner. Without an owner,
 * stop everything (used when the shell itself must silence the output).
 */
export function stopPronunciation(owner?: string): void {
  if (owner === undefined) {
    requestToken += 1;
    requestOwner = null;
    stopAudio();
    return;
  }
  if (requestOwner === owner) {
    requestToken += 1;
    requestOwner = null;
  }
  if (currentOwner === owner) {
    stopAudio();
  }
}

export function isPronunciationPlaying(owner?: string): boolean {
  return owner === undefined ? currentAudio !== null : currentOwner === owner;
}

/** Apply a new speed to the owner's current audio, if it is still playing. */
export function setPronunciationRate(rate: number, owner?: string): void {
  if (currentAudio === null) {
    return;
  }
  if (owner !== undefined && currentOwner !== owner) {
    return;
  }
  currentAudio.playbackRate = rate;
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
  owner?: string,
): Promise<void> {
  stopAudio();
  const url = URL.createObjectURL(audio);
  const element = new Audio(url);
  currentUrl = url;
  currentAudio = element;
  currentOwner = owner ?? null;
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
