/**
 * A short-lived handoff from Quick Note to the full Notes editor.
 *
 * The draft is content, so it is kept in memory only and keyed by a one-shot
 * token: events carry the token, never the fields, and the saved panel layout
 * holds only the token. The editor reads the seed once and clears it.
 */

export interface NoteEditorComposeSeed {
  typeKey: string;
  deckId: string;
  fields: Record<string, string>;
  tags: string[];
}

/** Long enough for the Notes pane to mount after the handoff. */
const TTL_MS = 15_000;

let pending: {
  token: string;
  seed: NoteEditorComposeSeed;
  at: number;
} | null = null;

function copySeed(seed: NoteEditorComposeSeed): NoteEditorComposeSeed {
  return {
    typeKey: seed.typeKey,
    deckId: seed.deckId,
    fields: { ...seed.fields },
    tags: [...seed.tags],
  };
}

/** Remember a Quick Note draft and return the token handed to the editor. */
export function primeNoteEditorCompose(
  seed: NoteEditorComposeSeed,
): string {
  const token = crypto.randomUUID();
  pending = { token, seed: copySeed(seed), at: Date.now() };
  return token;
}

/** The seed for this token, if it is still fresh. Reading does not consume. */
export function readNoteEditorComposeSeed(
  token: string,
): NoteEditorComposeSeed | null {
  if (
    pending === null ||
    pending.token !== token ||
    Date.now() - pending.at >= TTL_MS
  ) {
    return null;
  }
  return copySeed(pending.seed);
}

/** Drop the seed after the editor applied it (or on sign-out/tests). */
export function clearNoteEditorComposeSeed(token: string): void {
  if (pending?.token === token) {
    pending = null;
  }
}

/** Test seam: drop every pending compose seed. */
export function resetNoteEditorComposeSeeds(): void {
  pending = null;
}
