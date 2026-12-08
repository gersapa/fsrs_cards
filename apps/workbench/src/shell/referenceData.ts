/**
 * Shared reference data for the note editor: note types, decks, importance
 * labels, tags, and desired-retention options.
 *
 * Opening the Notes editor used to issue five requests before it could paint
 * the note. Review already warms this cache when it mounts, so pressing E can
 * render the editor from memory while a background refresh keeps it current.
 *
 * The cache is keyed by the API client (not a module singleton) because a
 * hosted sign-out swaps users without reloading the page; a new client must
 * never see the previous library's reference data.
 */

import type {
  DeckOut,
  FsrsCardsClient,
  ImportanceLabelOut,
  NoteTypeOut,
  TagOut,
} from "@fsrs-cards/api-client";

export const DEFAULT_IMPORTANCE_LABELS: ImportanceLabelOut[] = [
  { tier: "a", label: "Vital", value: 9 },
  { tier: "b", label: "High-Yield", value: 5 },
  { tier: "c", label: "Testable", value: 2 },
];

export const DEFAULT_RETENTION_OPTIONS = [0.8, 0.85, 0.9, 0.95, 0.97];

export interface ReferenceData {
  readonly types: NoteTypeOut[];
  readonly decks: DeckOut[];
  readonly labels: ImportanceLabelOut[];
  readonly tags: TagOut[];
  readonly retentionOptions: number[];
  readonly fetchedAt: number;
}

interface ReferenceState {
  current: ReferenceData | null;
  inflight: Promise<ReferenceData> | null;
}

const states = new WeakMap<FsrsCardsClient, ReferenceState>();

/** How long a Review-mounted prime trusts an existing snapshot. */
const PRIME_MAX_AGE_MS = 30_000;

function stateFor(client: FsrsCardsClient): ReferenceState {
  let state = states.get(client);
  if (state === undefined) {
    state = { current: null, inflight: null };
    states.set(client, state);
  }
  return state;
}

async function readFromServer(client: FsrsCardsClient): Promise<ReferenceData> {
  const [types, decks, labels, tags, settings] = await Promise.all([
    client.listNoteTypes(),
    client.listDecks(),
    client.listImportanceLabels(),
    client.listTags(),
    client.getSettings(),
  ]);
  return {
    types,
    decks,
    labels: labels.length ? labels : DEFAULT_IMPORTANCE_LABELS,
    tags,
    retentionOptions: settings.retention_options.length
      ? settings.retention_options
      : DEFAULT_RETENTION_OPTIONS,
    fetchedAt: Date.now(),
  };
}

/** The last successful snapshot, without touching the network. */
export function readReferenceData(
  client: FsrsCardsClient,
): ReferenceData | null {
  return states.get(client)?.current ?? null;
}

/**
 * Return a sufficiently fresh snapshot, or fetch one. Concurrent callers share
 * the same in-flight batch, so a Review prime and an editor mount cost one set
 * of requests. A failed refresh leaves the last good snapshot in place.
 */
export function ensureReferenceData(
  client: FsrsCardsClient,
  options: { maxAgeMs?: number } = {},
): Promise<ReferenceData> {
  const state = stateFor(client);
  const maxAgeMs = options.maxAgeMs ?? 0;
  // An in-flight refresh wins: a just-mounting editor should apply its result,
  // not the snapshot the event that started it was replacing.
  if (state.inflight !== null) {
    return state.inflight;
  }
  if (
    maxAgeMs > 0 &&
    state.current !== null &&
    Date.now() - state.current.fetchedAt <= maxAgeMs
  ) {
    return Promise.resolve(state.current);
  }
  const request = readFromServer(client)
    .then((data) => {
      state.current = data;
      return data;
    })
    .finally(() => {
      if (state.inflight === request) {
        state.inflight = null;
      }
    });
  state.inflight = request;
  return request;
}

/** Warm the cache without an await; failures are not user-facing. */
export function primeReferenceData(client: FsrsCardsClient): void {
  void ensureReferenceData(client, { maxAgeMs: PRIME_MAX_AGE_MS }).catch(
    () => undefined,
  );
}
