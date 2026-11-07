import { SectionMenuButton } from "../sidebar/SectionMenuButton";
import { useDeckTree } from "./DeckTreeProvider";

/** Pinned section options: undo or redo the last pin change. */
export function PinnedSectionMenuButton() {
  const { canUndoPin, canRedoPin, undoPin, redoPin } = useDeckTree();
  return (
    <SectionMenuButton
      title="Pinned section options"
      label="Pinned section"
      testId="deck-section-menu-pinned"
      active={canUndoPin || canRedoPin}
      items={[
        {
          label: "Undo",
          onSelect: undoPin,
          disabled: !canUndoPin,
          testId: "pinned-undo",
        },
        {
          label: "Redo",
          onSelect: redoPin,
          disabled: !canRedoPin,
          testId: "pinned-redo",
        },
      ]}
    />
  );
}
