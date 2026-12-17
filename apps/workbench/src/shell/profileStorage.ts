/**
 * One storage seam for desktop profiles.
 *
 * Device-level preferences (theme, layout, pane geometry) keep using
 * `localStorage` directly. Profile-level preferences go through
 * `profileStorage()`, which prefixes every key with the active local user id.
 * In hosted/browser mode the scope is disabled, so the wrapper is the raw
 * storage and existing behavior is unchanged.
 */

const PREFIX_ROOT = "fsrs-cards.profile.";
const MIGRATION_KEY = "fsrs-cards.profile-storage-migrated.v1";
const ASSISTANT_PROVIDERS = ["anthropic", "openai", "deepseek"] as const;

/** Unscoped keys that belong to the one local user and move into Default. */
export const LEGACY_PROFILE_KEYS = [
  "fsrs-cards.browse.saved-searches",
  "fsrs-cards.browse.pinned-search.v2",
  "fsrs-cards.browse.pinned-filter.v1",
  "fsrs-cards.browse.live-search.v1",
  "fsrs-cards.browse.match-case.v1",
  "fsrs-cards.browse.pinned-column.v1",
  "fsrs-cards.browse.columns",
  "fsrs-cards.search.v1",
  "fsrs-cards.quick-search.v1",
  "fsrs-cards.tag-suggestions.v1",
  "fsrs-cards.statistics.visible-graphs.v1",
  "fsrs-cards.statistics.active-tab.v1",
  "fsrs-cards.statistics.graph-order.v1",
  "fsrs-cards.fsrs-stats.v1",
  "fsrs-cards.study-mode.v1",
  "fsrs-cards.scheduling-tools.v1",
  "fsrs-cards.flags.last.v1",
  "fsrs-cards.deck-pins.v1",
  "fsrs-cards.deck-tree.expanded.v1",
  "fsrs-cards.deck-sidebar.sections.v1",
  "fsrs-cards.deck-sidebar.order.v1",
  "fsrs-cards.media.v1",
  "fsrs-cards.io.custom-colours",
  "fsrs-cards.assistant.provider.v1",
  "fsrs-cards.assistant.mode.v1",
  "fsrs-cards.assistant.font-size.v1",
  "fsrs-cards.assistant.conversations.v1",
  "fsrs-cards.assistant.active.v1",
  "fsrs-cards.assistant.api-key.v1",
  "fsrs-cards.assistant.bulk-job.v1",
  "fsrs-cards.drag-confirm.v1",
  "fsrs-cards.browse.filter-width.v1",
  "fsrs-cards.browse.search-split.v1",
  "fsrs-cards.browse.column-widths.v1",
  "fsrs-cards.browse.filters-visible.v1",
  "fsrs-cards.browse.section-order.v1",
  "fsrs-cards.browse.editor-pane.v1",
  "fsrs-cards.media.column-widths.v1",
  "fsrs-cards.media.tag-pane-width.v1",
  "fsrs-cards.media.tag-pane.v1",
  "fsrs-cards.note-types.list-width.v1",
] as const;

let activeUserId: string | null = null;
let scopeEnabled = false;
const scopeListeners = new Set<() => void>();

/**
 * Subscribe to profile scope changes. Preference modules whose values are
 * cached per profile reset their cache here so an in-place account switch
 * never reads or writes the previous account's values.
 */
export function onProfileScopeChange(listener: () => void): () => void {
  scopeListeners.add(listener);
  return () => {
    scopeListeners.delete(listener);
  };
}

export function setProfileStorageScope(
  userId: string | null,
  enabled: boolean,
): void {
  const nextUserId = enabled && userId ? userId : null;
  const changed =
    nextUserId !== activeUserId || (nextUserId !== null) !== scopeEnabled;
  activeUserId = nextUserId;
  scopeEnabled = nextUserId !== null;
  if (!changed) {
    return;
  }
  for (const listener of scopeListeners) {
    try {
      listener();
    } catch {
      // A failing cache reset must not block the scope switch.
    }
  }
}

/** Remove hosted account data that was stored before per-account scoping. */
export function clearUnscopedProfileStorage(
  storage: Storage | null = null,
): void {
  const target = deviceStorage(storage);
  if (!target) {
    return;
  }
  const legacy = new Set<string>(LEGACY_PROFILE_KEYS);
  const keys: string[] = [];
  for (let index = 0; index < target.length; index += 1) {
    const key = target.key(index);
    if (
      key !== null &&
      (legacy.has(key) || key.startsWith("fsrs-cards.assistant."))
    ) {
      keys.push(key);
    }
  }
  for (const key of keys) {
    try {
      target.removeItem(key);
    } catch {
      // Storage can be unavailable; the scoped keys still isolate accounts.
    }
  }
}

/** The raw device storage; never prefixed. */
export function deviceStorage(storage: Storage | null = null): Storage | null {
  if (storage) {
    return storage;
  }
  try {
    const scopedWindow = globalThis as typeof globalThis & {
      window?: Window;
    };
    return (
      globalThis.localStorage ??
      scopedWindow.window?.localStorage ??
      null
    );
  } catch {
    return null;
  }
}

/** The active profile's storage, or the raw device storage when unscoped. */
export function profileStorage(storage: Storage | null = null): Storage | null {
  const target = deviceStorage(storage);
  if (!target) {
    return null;
  }
  if (!scopeEnabled || !activeUserId) {
    return target;
  }
  return new ScopedStorage(target, prefixFor(activeUserId));
}

/** Read a remembered disclosure state; missing or blocked storage is closed. */
export function readDisclosure(key: string): boolean {
  try {
    return profileStorage()?.getItem(key) === "true";
  } catch {
    return false;
  }
}

/** Remember a disclosure state for the active profile. */
export function persistDisclosure(key: string, open: boolean): void {
  try {
    profileStorage()?.setItem(key, open ? "true" : "false");
  } catch {
    // Blocked storage must not break the surface.
  }
}

class ScopedStorage implements Storage {
  constructor(
    private readonly target: Storage,
    private readonly prefix: string,
  ) {}

  get length(): number {
    return this.keys().length;
  }

  clear(): void {
    for (const key of this.keys()) {
      this.removeItem(key);
    }
  }

  getItem(key: string): string | null {
    return this.target.getItem(this.prefix + key);
  }

  key(index: number): string | null {
    return this.keys()[index] ?? null;
  }

  removeItem(key: string): void {
    this.target.removeItem(this.prefix + key);
  }

  setItem(key: string, value: string): void {
    this.target.setItem(this.prefix + key, value);
  }

  private keys(): string[] {
    const keys: string[] = [];
    for (let index = 0; index < this.target.length; index += 1) {
      const key = this.target.key(index);
      if (key?.startsWith(this.prefix)) {
        keys.push(key.slice(this.prefix.length));
      }
    }
    return keys;
  }
}

function prefixFor(userId: string): string {
  return `${PREFIX_ROOT}${userId}.`;
}

function assistantProviderKeys(provider: string): string[] {
  return [
    `fsrs-cards.assistant.api-key.${provider}.v1`,
    `fsrs-cards.assistant.model.${provider}.v1`,
    `fsrs-cards.assistant.library-read.${provider}.v1`,
    `fsrs-cards.assistant.propose.${provider}.v1`,
    `fsrs-cards.assistant.provenance-tag.${provider}.v1`,
  ];
}

function fastAddLegacyKeys(userId: string): Array<[string, string]> {
  return [
    [
      `fsrs-cards.fast-add.last-deck.v1.${userId}`,
      "fsrs-cards.fast-add.last-deck.v1",
    ],
    [
      `fsrs-cards.fast-add.last-type.v1.${userId}`,
      "fsrs-cards.fast-add.last-type.v1",
    ],
  ];
}

/**
 * Copy the old single-profile browser state into the migrated Default profile.
 *
 * Only the first call succeeds; the device-level marker prevents a later new
 * profile from inheriting another person's assistant keys or saved searches.
 * Legacy keys are left in place for downgrade safety. Returns false when the
 * copy could not complete, so the caller can keep the unscoped behavior for
 * this session and retry on the next launch.
 */
export function migrateLegacyProfileStorage(
  userId: string,
  storage: Storage | null = null,
): boolean {
  const target = deviceStorage(storage);
  if (!target || !userId) {
    return false;
  }
  try {
    if (target.getItem(MIGRATION_KEY)) {
      return true;
    }
    const scoped = new ScopedStorage(target, prefixFor(userId));
    const copy = (from: string, to: string = from): void => {
      const value = target.getItem(from);
      if (value !== null && scoped.getItem(to) === null) {
        scoped.setItem(to, value);
      }
    };
    for (const key of LEGACY_PROFILE_KEYS) {
      copy(key);
    }
    for (const provider of ASSISTANT_PROVIDERS) {
      for (const key of assistantProviderKeys(provider)) {
        copy(key);
      }
    }
    for (const [from, to] of fastAddLegacyKeys(userId)) {
      copy(from, to);
    }
    target.setItem(MIGRATION_KEY, JSON.stringify({ version: 1, userId }));
    return true;
  } catch {
    return false;
  }
}
