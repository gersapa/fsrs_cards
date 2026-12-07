import type { DeckOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { DialogFrame } from "./DialogFrame";
import { createDeckPath, parseDeckPath } from "./deckPath";
import { useServices } from "./PanelServicesContext";
import pickerStyles from "./Picker.module.css";

/**
 * Create a `Parent::Child` deck path from any surface.
 *
 * The form owns the request so the editor and Browser share one preset
 * lookup, validation, and error message. The caller decides whether to close
 * or reopen the deck picker with the returned deck selected.
 */
export function NewDeckDialog({
  decks,
  coverViewport = false,
  onCreated,
  onClose,
}: {
  decks: DeckOut[];
  coverViewport?: boolean;
  onCreated: (deckId: string, updatedDecks: DeckOut[]) => void;
  onClose: () => void;
}) {
  const { client, events } = useServices();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function requestClose(): void {
    if (!busy) {
      onClose();
    }
  }

  async function submit(): Promise<void> {
    if (busy) {
      return;
    }
    const parts = parseDeckPath(name);
    if (parts === null) {
      if (name.trim() !== "") {
        setError("Deck paths cannot contain empty segments. Use Name::Subdeck.");
      }
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const [presets, freshDecks] = await Promise.all([
        client.listPresets(),
        client.listDecks(),
      ]);
      const presetId = presets[0]?.preset_id ?? decks[0]?.preset_id;
      if (!presetId) {
        setError("No scheduling preset is available.");
        return;
      }
      const { deckId, decks: updatedDecks } = await createDeckPath(
        client,
        parts,
        presetId,
        freshDecks,
      );
      events.emit("decks.changed", {});
      onCreated(deckId, updatedDecks);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not create the deck.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogFrame
      title="New deck"
      subject="new deck"
      hint="Create a deck path such as Parent::Child; existing segments are reused."
      helpTopic="decks"
      testId="new-deck-dialog"
      className={pickerStyles.smallWindow}
      coverViewport={coverViewport}
      onClose={requestClose}
    >
      <form
        className={pickerStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className={pickerStyles.field}>
          <span>Deck name</span>
          <input
            autoFocus
            aria-label="New deck name"
            placeholder="Parent::Child"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {error ? (
          <p className={pickerStyles.error} role="alert">
            {error}
          </p>
        ) : null}
        <footer className={pickerStyles.footer}>
          <span className={pickerStyles.spacer} />
          <button
            className={pickerStyles.primary}
            type="submit"
            disabled={busy || !name.trim()}
          >
            {busy ? "Saving…" : "Add deck"}
          </button>
          <button
            className={pickerStyles.secondary}
            type="button"
            disabled={busy}
            onClick={requestClose}
          >
            Cancel
          </button>
        </footer>
      </form>
    </DialogFrame>
  );
}
