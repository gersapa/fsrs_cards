import type {
  CardOut,
  DeckOut,
  ImportanceLabelOut,
  MediaListItemOut,
  NoteImportanceOut,
  NoteOut,
  NoteTypeOut,
  OptionInput,
  TagOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  mdiImagePlus,
  mdiRedo,
  mdiTableRefresh,
  mdiUndo,
  mdiViewDashboard,
} from "@mdi/js";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import {
  droppedPositionalValues,
  mapFieldsPositionally,
  noteTypeChangeBlocked,
} from "./noteTypeMapping";
import { FieldsEditor, type FieldSaveChanges } from "../noteTypes/FieldsEditor";
import { setEditorDirty } from "../shell/editorDirtyState";
import {
  clearEditingNoteSubject,
  setEditingNoteSubject,
  type EditingNoteSubject,
} from "../shell/editingNoteScope";
import { ContextMenu } from "../shell/ContextMenu";
import { ImageOcclusionEditor } from "./ImageOcclusionEditor";
import { MdiIcon } from "./MdiIcon";
import {
  choiceLetterForNumber,
  choiceLetters,
  choiceNumber,
  choiceSpecOf,
  stripChoicePrefix,
  clozeFieldNameOf,
  matchSavedCard,
  previewCards,
  previewIndexForSavedCard,
  renderPreview,
} from "../noteTypes/preview";
import {
  adjacentField,
  firstFocusableField,
  visibleFieldDefs,
} from "./fieldVisibility";
import {
  clearNoteEditorSeed,
  readNoteEditorSeed,
} from "../shell/noteEditorSeed";
import {
  clearNoteEditorComposeSeed,
  readNoteEditorComposeSeed,
  type NoteEditorComposeSeed,
} from "../shell/noteEditorComposeSeed";
import {
  DEFAULT_IMPORTANCE_LABELS,
  DEFAULT_RETENTION_OPTIONS,
  ensureReferenceData,
  readReferenceData,
  type ReferenceData,
} from "../shell/referenceData";
import { normalizeExternalUrl } from "../noteTypes/cardMarkdownPolicy";
import { noteFieldRole } from "../noteTypes/noteFields";
import { getCapturePreferences } from "../noteTypes/capturePreferences";
import {
  captureClozeType,
  isCaptureShortcutType,
  orderedNoteTypeFields,
  parseCaptureSyntax,
  primaryCaptureFieldName,
  secondaryCaptureFieldName,
} from "../noteTypes/captureSyntax";
import {
  applyTextInsertion,
  captureTextInsertion,
  joinMediaMarkdown,
  mediaAltFromName,
  mediaLinkMarkdown,
  mediaMarkdown,
  MEDIA_ACCEPT,
  mediaRejectionHint,
  pickMediaFiles,
  trimSelectionWhitespace,
} from "../media/editorMedia";
import { useMediaContext } from "../media/MediaContext";
import { MediaLinkViewer } from "../media/MediaLinkViewer";
import { extractPastedDiagrams } from "../media/pastedDiagram";
import { pastedHtmlToMarkdown } from "../media/pastedHtml";
import { normalizePastedDollarMath } from "../media/pastedMath";
import { TemplatesEditor } from "../noteTypes/TemplatesEditor";
import { OcclusionCard } from "../noteTypes/OcclusionCard";
import { scopedCardCss } from "../noteTypes/defaultCardCss";
import {
  emptyOcclusionDocument,
  occlusionMediaId,
  occlusionSpecOf,
  serializeOcclusion,
} from "../noteTypes/occlusion";
import { TemplateSegments } from "../noteTypes/TemplateSegments";
import { createPlatformAdapter } from "../platform";
import { registerThemeRoot } from "../theme/theme";
import {
  installCardFontScaleShortcuts,
  registerCardFontRoot,
} from "../theme/cardFontScale";
import { ExportMenu, type ExportFormat } from "../shell/ExportMenu";
import { FlagButton, type FlagButtonHandle } from "../shell/FlagButton";
import { rememberLastFlag } from "../shell/flags";
import { FloatingWindow } from "../shell/FloatingWindow";
import { HelpButton } from "../shell/HelpButton";
import { ownerWindowOf } from "../shell/portalTarget";
import { resolveReviewHistoryOpenShortcut } from "../shell/reviewHistory";
import { isCloseShortcutEvent, isSaveShortcutEvent } from "../shell/saveShortcut";
import { useFocusTrap } from "../shell/useFocusTrap";
import {
  appendSuggestedTag,
  filterSuggestedTags,
} from "../tagSuggestions/tagSuggestions";
import {
  getTagSuggestionPrefs,
  subscribeTagSuggestionPrefs,
  type TagSuggestionPrefs,
} from "../tagSuggestions/tagSuggestionPreferences";
import { useTagSuggestions } from "../tagSuggestions/useTagSuggestions";
import { formatTagList, parseTagList, sameTagList } from "../tags/tagList";
import {
  PanelServicesProvider,
  useServices,
} from "../shell/PanelServicesContext";
import type { PanelInstance } from "../shell/types";
import { deckPathLabel } from "../shell/deckPath";
import { DeckPickerDialog } from "../shell/DeckPickerDialog";
import { NewDeckDialog } from "../shell/NewDeckDialog";
import {
  CardPropertiesMenu,
  type CardPropertiesRow,
} from "../shell/CardPropertiesMenu";
import { CardActionsMenu } from "../shell/CardActionsMenu";
import { EXPLAIN_CARD_PROMPT, REWRITE_CARD_PROMPT } from "../shell/assistantPrompts";
import { RescheduleDialog } from "../shell/reschedule/RescheduleDialog";
import type { RescheduleCard } from "../shell/reschedule/rescheduleMath";
import { resolveCardToolShortcut } from "../shell/cardToolShortcuts";
import { CardInfoDialog } from "./CardInfoDialog";
import { CardTypeDialog } from "./CardTypeDialog";
import { ManageNoteTypesDialog } from "./NoteTypeDialogs";
import { NoteTypePickerDialog } from "../shell/NoteTypePickerDialog";
import { MediaPickerDialog } from "./MediaPickerDialog";
import { previewWindowBoxPreference } from "./previewWindowPreferences";
import {
  MarkdownFieldEditor,
  type FieldEditorHandle,
  type FieldFocusRequest,
} from "./MarkdownFieldEditor";
import {
  FieldHistory,
  restorePointFor,
  type RestorePoint,
} from "./fieldHistory";
import {
  defaultOptions,
  previewText,
  sameFields,
  sameOptions,
  type OptionDraft,
} from "./editorDraft";
import styles from "./NoteEditor.module.css";

type Mode = "new" | "edit";
type MenuId = "properties" | "actions" | "notes" | null;

interface FieldSelection {
  field: string;
  start: number;
  end: number;
  snapshot: string;
}

const STATE_LABELS = ["New", "Learning", "Review", "Relearning"] as const;
const STATE_CLASSES: readonly (string | undefined)[] = [
  styles.stateNew,
  styles.stateLearning,
  styles.stateReview,
  styles.stateRelearning,
];
const CLOZE_PATTERN = /\{\{c(\d+)::([\s\S]+?)\}\}/g;
const FIELD_TOKEN = /\{\{(\w+)\}\}/g;
type ImportanceTier = "a" | "b" | "c";

const PREVIEW_WIDTH_KEY = "fsrs-cards.notes.preview-width.v1";
const PANE_MODE_KEY = "fsrs-cards.notes.pane-mode.v1";

/**
 * Whether a document-level chord belongs to this editor.
 *
 * Focus inside the editor root always qualifies. Clicking non-focusable
 * chrome such as the Note preview drops focus to the document body (or to a
 * host container that wraps the editor); a pointer press inside the editor
 * still marks it as the surface the user last worked in. `active` keeps the
 * docked Notes pane's chords working after focus falls to the page chrome.
 */
/** A DOM node from any same-origin window (a detached pane's document). */
function eventTargetNode(target: EventTarget | null): Node | null {
  if (target === null || typeof target !== "object") {
    return null;
  }
  return typeof (target as Node).nodeType === "number" ? (target as Node) : null;
}

function editorOwnsChordFocus(
  doc: Document,
  root: HTMLElement,
  target: Node | null,
  activeElement: Element | null,
  active: boolean,
  pointerInside: boolean,
): boolean {
  if (
    (target !== null && root.contains(target)) ||
    (activeElement !== null && root.contains(activeElement))
  ) {
    return true;
  }
  const focusOnChrome =
    activeElement === null ||
    activeElement === doc.body ||
    activeElement === doc.documentElement;
  const focusOnHost =
    activeElement !== null && !focusOnChrome && activeElement.contains(root);
  if (!focusOnChrome && !focusOnHost) {
    return false;
  }
  return active || pointerInside;
}

type PaneMode = "split" | "editor";
type PreviewFace = "front" | "back";

type CaptureNotice =
  | { kind: "auto-switch"; previousTypeKey: string }
  | { kind: "manual" }
  | { kind: "edit-type" }
  | { kind: "no-cloze" }
  | { kind: "answer" };

function readPreviewWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PREVIEW_WIDTH_KEY));
    return Number.isFinite(raw) && raw >= 20 && raw <= 70 ? raw : 42;
  } catch {
    return 42;
  }
}

function readPaneMode(): PaneMode {
  try {
    // Older profiles may hold "preview"; the two-state toggle treats it as split.
    return localStorage.getItem(PANE_MODE_KEY) === "editor" ? "editor" : "split";
  } catch {
    return "split";
  }
}

function persistPreviewWidth(width: number): void {
  try {
    localStorage.setItem(PREVIEW_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Blocked storage must not break the editor.
  }
}

function persistPaneMode(mode: PaneMode): void {
  try {
    localStorage.setItem(PANE_MODE_KEY, mode);
  } catch {
    // Blocked storage must not break the editor.
  }
}

export interface NoteEditorProps {
  /** Set by the Notes panel; the editor renders the panel title and config. */
  instance?: PanelInstance;
  /** Owning browser panel for an embedded editor, used by shell-owned overlays. */
  ownerPanelId?: string | null;
  /**
   * True while the Notes pane is Dockview's active pane. The save and close
   * chords still apply when focus sits on the pane body, such as after a mouse
   * save moved it off the disabled button.
   */
  active?: boolean;
  /**
   * The Notes panel publishes the open note for the assistant's on-demand
   * read. Embedded editors leave this off.
   */
  assistantContext?: boolean;
  /** The note to open initially. Embedded editors pass the selected card's note. */
  noteId?: string | null;
  /** Renders for the card browser pane rather than as a dockview panel. */
  embedded?: boolean;
  /**
   * Host asked for an explicit open (the floating card window or the Browser
   * editor pane): focus the first field once, even though the editor is
   * embedded. On a docked Browser pane the host clears this after handling it
   * so selecting another row does not steal keyboard focus from the table.
   */
  focusOnOpen?: boolean;
  /** Called after a one-shot explicit-open focus was attempted. */
  onFocusOnOpenHandled?: () => void;
  /**
   * Where the Front/Back preview sits. The browser's right-hand dock stacks the
   * fields above the preview instead of placing it beside them.
   */
  previewPosition?: "side" | "bottom";
  /** Browser host may own the split/preview toggle instead of the editor. */
  paneMode?: PaneMode;
  onPaneModeToggle?: () => void;
  hidePaneToggle?: boolean;
  /**
   * Closes a host-provided editor (the floating card window). The Notes panel
   * leaves this unset and asks the shell to close its pane instead.
   */
  onClose?: () => void;
  /** Browser host controls rendered in the editor's top action bar. */
  browserControls?: {
    dock: "bottom" | "right";
    onToggleDock: () => void;
    onHide: () => void;
    /** Opens the same editor as a floating window over the browser. */
    onFloat: () => void;
  };
  /**
   * Browser host: the saved card whose row opened this editor. The matching
   * preview card is selected once, so the Card type selector and flag button
   * start on the card the user clicked.
   */
  initialCardId?: string | null;
  /** Reports the saved card currently shown, for the Browser's floating window. */
  onActiveCardChange?: (cardId: string | null) => void;
  /**
   * Hosted by the floating browser card window: its portaled Fields/Card types
   * dialogs must paint above that window's layer.
   */
  elevatedOverlays?: boolean;
  /**
   * Lets a host window (the floating card editor) run this editor's own close
   * path, including the unsaved-changes confirmation.
   */
  closeRequestRef?: { current: (() => void) | null };
}

type FieldUpdater =
  | Record<string, string>
  | ((current: Record<string, string>) => Record<string, string>);

/**
 * Editor message box: traps focus and lets Left/Right (and Up/Down) move
 * between its action buttons, so Enter presses the selected one.
 */
function ArrowActionDialog({
  role = "dialog",
  label,
  onDismiss,
  children,
}: {
  role?: "dialog" | "alertdialog";
  label: string;
  onDismiss(): void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, onDismiss, { arrowNavigation: true });
  return (
    <div
      className={styles.dialogBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onDismiss();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role={role}
        aria-modal="true"
        aria-label={label}
      >
        {children}
      </div>
    </div>
  );
}

/** The review card's ⋯ trigger, shown inactive inside the preview window. */
function PreviewMenuButton() {
  return (
    <button
      className={styles.previewReviewMenuButton}
      type="button"
      aria-label="Card actions"
      title="Card actions are not available in the preview"
      disabled
    >
      ⋮
    </button>
  );
}

export function NoteEditor({
  instance,
  ownerPanelId = null,
  active = false,
  assistantContext = false,
  noteId,
  embedded = false,
  focusOnOpen = false,
  onFocusOnOpenHandled,
  previewPosition = "side",
  paneMode: paneModeProp,
  onPaneModeToggle,
  hidePaneToggle = false,
  onClose,
  browserControls,
  elevatedOverlays = false,
  closeRequestRef,
  initialCardId = null,
  onActiveCardChange,
}: NoteEditorProps) {
  const stackedPreview = previewPosition === "bottom";
  const services = useServices();
  const { client, events } = services;
  // Panels are typed and may be docked more than once, so the form id used by
  // the Save button must be unique per instance.
  const formId = useId();
  // Ends an in-flight split/resize drag, so unmounting the panel mid-drag does
  // not leave window listeners behind.
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const initialDeckId =
    instance?.type === "notes" ? instance.config.deckId ?? "" : "";
  const initialNoteId =
    noteId ?? (instance?.type === "notes" ? instance.config.noteId ?? null : null);
  const initialComposeToken =
    instance?.type === "notes" ? instance.config.draftToken ?? null : null;

  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [labels, setLabels] = useState<ImportanceLabelOut[]>(
    DEFAULT_IMPORTANCE_LABELS,
  );
  const [tags, setTags] = useState<TagOut[]>([]);
  const [retentionOptions, setRetentionOptions] = useState<number[]>(DEFAULT_RETENTION_OPTIONS);
  const [mode, setMode] = useState<Mode>("new");
  const [selectedNote, setSelectedNote] = useState<NoteOut | null>(null);
  const [cardFlags, setCardFlags] = useState<Record<string, number>>({});
  const [cardSuspensions, setCardSuspensions] = useState<Record<string, boolean>>(
    {},
  );
  const [cardBurials, setCardBurials] = useState<Record<string, boolean>>({});
  const [flagBusy, setFlagBusy] = useState(false);
  const [cardActionBusy, setCardActionBusy] = useState(false);
  const [cardInfoOpen, setCardInfoOpen] = useState(false);
  const [rescheduleCard, setRescheduleCard] = useState<RescheduleCard | null>(
    null,
  );
  // The keydown listener is rebound in a passive effect; a ref keeps the
  // dialog state it reads in step with the render that opened it.
  const cardInfoOpenRef = useRef(false);
  const [typeKey, setTypeKey] = useState("basic");
  const [deckId, setDeckId] = useState(initialDeckId);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<OptionDraft[]>(defaultOptions());
  const [tagsText, setTagsText] = useState("");
  const [tagSuggestionPrefs, setTagSuggestionPrefs] =
    useState<TagSuggestionPrefs>(getTagSuggestionPrefs);
  const [importance, setImportance] = useState<ImportanceTier | null>(null);
  const [noteImportance, setNoteImportance] = useState<NoteImportanceOut | null>(
    null,
  );
  const [retention, setRetention] = useState<number | null>(null);
  const [retentionMixed, setRetentionMixed] = useState(false);
  const [retentionTouched, setRetentionTouched] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewWidth, setPreviewWidth] = useState(readPreviewWidth);
  const [paneModeState, setPaneModeState] = useState<PaneMode>(readPaneMode);
  const paneMode = paneModeProp ?? paneModeState;
  const [resizing, setResizing] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [ioMaskEditorVisible, setIoMaskEditorVisible] = useState(true);
  const [ioResetGeneration, setIoResetGeneration] = useState(0);
  const [clozeOrdinal, setClozeOrdinal] = useState(1);
  const [fieldsDialog, setFieldsDialog] = useState(false);
  const [cardsDialog, setCardsDialog] = useState(false);
  const [cardsOffset, setCardsOffset] = useState({ x: 0, y: 0 });
  const cardsDragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const cardsPopupRef = useRef<{ window: Window; root: Root } | null>(null);
  const [fieldsOffset, setFieldsOffset] = useState({ x: 0, y: 0 });
  const fieldsDragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const fieldsPopupRef = useRef<{ window: Window; root: Root } | null>(null);
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [collapsedFields, setCollapsedFields] = useState<Record<string, boolean>>({});
  const [previewFace, setPreviewFace] = useState<PreviewFace>("front");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRevealed, setPreviewRevealed] = useState(false);
  const [previewSelected, setPreviewSelected] = useState<string[]>([]);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewWasOpenRef = useRef(false);
  const [pendingTypeChange, setPendingTypeChange] = useState<string | null>(null);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [flagOpen, setFlagOpen] = useState(false);
  const flagTriggerRef = useRef<HTMLButtonElement | null>(null);
  const flagButtonRef = useRef<FlagButtonHandle | null>(null);
  // The shortcut listener is rebound in a passive effect; read the open menus
  // from a ref so the first key after a menu opens uses the current state.
  const menuOpenRef = useRef({ flagOpen, openMenu });
  menuOpenRef.current = { flagOpen, openMenu };
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerNotes, setPickerNotes] = useState<NoteOut[]>([]);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [newDeckOrigin, setNewDeckOrigin] = useState<"deck-picker" | null>(null);
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [deckPickerInitialId, setDeckPickerInitialId] = useState<string | null>(
    null,
  );
  const [cardTypeOpen, setCardTypeOpen] = useState(false);
  const propertiesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement | null>(null);
  /** Row to focus when Card properties reopens after a picker or dialog. */
  const [propertiesFocusRow, setPropertiesFocusRow] =
    useState<CardPropertiesRow | null>(null);
  /** The P shortcut opens the menu on the current importance tier. */
  const [propertiesInitialFocus, setPropertiesInitialFocus] = useState<
    "importance" | null
  >(null);
  /** The row whose picker is open, so closing it returns to the menu. */
  const [propertiesReturnRow, setPropertiesReturnRow] =
    useState<CardPropertiesRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  // Disabling the clicked Save button drops focus to the document body, which
  // would leave Ctrl+S and Ctrl+W unclaimed until the user clicks back in.
  const restoreFocusAfterSaveRef = useRef(false);
  const [captureNotice, setCaptureNotice] = useState<CaptureNotice | null>(
    null,
  );
  const [typeManuallyChosen, setTypeManuallyChosen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Focus returns to Save only after the trap unmounts; focusing while it is
  // still mounted would be pulled back into the dialog.
  const refocusAfterConfirmCloseRef = useRef(false);
  const fieldHandles = useRef<Record<string, FieldEditorHandle | null>>({});
  const fieldToggleRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // Fields focused in this note/type editing session. Tab puts the caret at a
  // field's end on its first visit and restores the caret on later visits.
  const visitedFieldsRef = useRef<Record<string, boolean>>({});
  // One-shot explicit-open focus (floating card window / Browser editor pane).
  const openFocusConsumedRef = useRef(false);
  const [sourceFields, setSourceFields] = useState<Record<string, boolean>>({});
  const [focusRequest, setFocusRequest] = useState<
    (FieldFocusRequest & { field: string }) | null
  >(null);
  const focusTokenRef = useRef(0);
  const [mediaLinkViewer, setMediaLinkViewer] = useState<{
    mediaId: string;
    label: string;
  } | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const mediaTargetRef = useRef<FieldSelection | null>(null);
  const [mediaLinkTarget, setMediaLinkTarget] = useState<{
    target: FieldSelection;
    text: string;
  } | null>(null);
  const [mediaInsertTarget, setMediaInsertTarget] =
    useState<FieldSelection | null>(null);
  const [mediaMenu, setMediaMenu] = useState<{
    x: number;
    y: number;
    target: FieldSelection;
  } | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(0);
  const media = useMediaContext();
  const deckOptionsPanelId = ownerPanelId ?? instance?.id ?? null;
  const tagsInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  /** The last pointer press landed inside this editor's root (not a portaled overlay). */
  const pointerInsideRef = useRef(false);
  const saveRef = useRef<() => void>(() => {});
  const closeRef = useRef<() => void>(() => {});
  // A save is in flight from the chord until its result is committed. Ctrl/Cmd+W
  // during that window waits for the save instead of asking to discard a draft
  // that is already being written.
  const savingRef = useRef(false);
  const closeAfterSaveRef = useRef(false);
  // Per-note-type drafts keep both the field values and the legacy option rows
  // when the user switches type and switches back. A type change is local until
  // Save, so a value the target cannot hold is not discarded before the user
  // confirms the save.
  const typeDraftsRef = useRef<
    Record<string, { fields: Record<string, string>; options: OptionDraft[] }>
  >({});
  // A flag read may finish after the user switched cards; the generation
  // counter keeps the newer read or write authoritative.
  const flagRequestRef = useRef(0);
  // The note and card ids whose flag/suspension/burial state is already loaded,
  // so a content save does not refetch three reads per unchanged card.
  const cardStateKeyRef = useRef<string | null>(null);
  const appliedInitialCardRef = useRef<{
    noteId: string;
    cardId: string;
  } | null>(null);
  // Field-text undo/redo. Snapshots are whole field maps stored by reference;
  // every commit replaces the map instead of mutating it.
  const [fieldHistory] = useState(() => new FieldHistory());
  const fieldsRef = useRef<Record<string, string>>(fields);
  const lastFocusedFieldRef = useRef<string | null>(null);
  // A synchronous "the user typed" flag. The `dirty` memo below is only read
  // on render, which can lag the background note revalidation that follows a
  // seeded open; this ref closes that gap.
  const draftTouchedRef = useRef(false);
  // The note whose first field was already focused by this editor instance.
  const autoFocusedNoteRef = useRef<string | null>(null);
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  });

  const syncHistoryButtons = useCallback(() => {
    setHistoryState((current) =>
      current.canUndo === fieldHistory.canUndo &&
      current.canRedo === fieldHistory.canRedo
        ? current
        : { canUndo: fieldHistory.canUndo, canRedo: fieldHistory.canRedo },
    );
  }, [fieldHistory]);

  const replaceFields = useCallback((next: FieldUpdater) => {
    const value =
      typeof next === "function" ? next(fieldsRef.current) : next;
    fieldsRef.current = value;
    setFields(value);
  }, []);

  const resetFieldHistory = useCallback(() => {
    fieldHistory.reset();
    lastFocusedFieldRef.current = null;
    setHistoryState((current) =>
      current.canUndo || current.canRedo
        ? { canUndo: false, canRedo: false }
        : current,
    );
  }, [fieldHistory]);

  /** Apply a user edit and record the state before it as one undo step. */
  function commitFields(
    next: FieldUpdater,
    options: { boundary?: boolean } = {},
  ): void {
    const current = fieldsRef.current;
    const value = typeof next === "function" ? next(current) : next;
    if (sameFields(current, value)) {
      return;
    }
    draftTouchedRef.current = true;
    fieldHistory.record(current, Date.now(), options.boundary ?? false);
    replaceFields(value);
    syncHistoryButtons();
  }

  const requestFieldFocus = useCallback(
    (field: string, start: number, end?: number) => {
      setFocusedField(field);
      lastFocusedFieldRef.current = field;
      setFocusRequest({
        field,
        start,
        end,
        token: ++focusTokenRef.current,
      });
    },
    [],
  );

  const focusRestoredField = useCallback(
    (point: RestorePoint | null) => {
      if (point === null) {
        return;
      }
      requestFieldFocus(point.field, point.caret, point.caret);
    },
    [requestFieldFocus],
  );

  const undoFieldEdit = useCallback(
    (preferredField: string | null) => {
      const current = fieldsRef.current;
      const restored = fieldHistory.undo(current);
      if (restored === null) {
        syncHistoryButtons();
        return;
      }
      const point = restorePointFor(current, restored, preferredField);
      replaceFields(restored);
      focusRestoredField(point);
      syncHistoryButtons();
    },
    [fieldHistory, focusRestoredField, replaceFields, syncHistoryButtons],
  );

  const redoFieldEdit = useCallback(
    (preferredField: string | null) => {
      const current = fieldsRef.current;
      const restored = fieldHistory.redo(current);
      if (restored === null) {
        syncHistoryButtons();
        return;
      }
      const point = restorePointFor(current, restored, preferredField);
      replaceFields(restored);
      focusRestoredField(point);
      syncHistoryButtons();
    },
    [fieldHistory, focusRestoredField, replaceFields, syncHistoryButtons],
  );

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const selectedType = useMemo(
    () => noteTypes.find((noteType) => noteType.key === typeKey),
    [noteTypes, typeKey],
  );
  const tagSuggestions = useTagSuggestions({
    client,
    open: tagSuggestionPrefs.editorChips && ready,
    noteType: selectedType?.key ?? null,
    fields,
  });
  const visibleTagSuggestions = useMemo(
    () => filterSuggestedTags(tagSuggestions.tags, tagsText),
    [tagSuggestions.tags, tagsText],
  );
  const isClozeType = selectedType?.kind === "cloze";
  const choiceSpec = useMemo(() => choiceSpecOf(selectedType), [selectedType]);
  const ioSpec = useMemo(() => occlusionSpecOf(selectedType), [selectedType]);
  const isImageOcclusion = selectedType?.kind === "image_occlusion";
  const ioImageMediaId = ioSpec
    ? occlusionMediaId(fields[ioSpec.imageField] ?? "")
    : "";
  const visibleFields = useMemo(
    () =>
      visibleFieldDefs(
        selectedType?.fields,
        choiceSpec?.correctField ?? null,
        ioSpec ? [ioSpec.occlusionField, ioSpec.imageField] : [],
      ),
    [choiceSpec, ioSpec, selectedType],
  );

  // First-visit Tab placement belongs to one note/type editing session.
  const focusSessionKey = `${selectedNote?.note_id ?? "new"}:${
    selectedType?.key ?? ""
  }`;
  useEffect(() => {
    visitedFieldsRef.current = {};
  }, [focusSessionKey]);

  // Opening the editor or switching notes puts the caret in the first field
  // the user can type in. Revalidating the same note does not steal focus.
  // An explicit host open is one-shot and can happen in an embedded editor.
  useEffect(() => {
    if (!focusOnOpen) {
      openFocusConsumedRef.current = false;
    }
    const openFocusRequested =
      focusOnOpen && !openFocusConsumedRef.current;
    if (
      !(openFocusRequested || (!embedded && active)) ||
      !ready ||
      selectedType === null ||
      busy
    ) {
      return;
    }
    const focusNoteId = selectedNote?.note_id ?? "new";
    if (!openFocusRequested && autoFocusedNoteRef.current === focusNoteId) {
      return;
    }
    const first = firstFocusableField(visibleFields, {
      collapsed: collapsedFields,
      hidden: Boolean(isImageOcclusion && ioMaskEditorVisible),
    });
    if (first === null) {
      if (openFocusRequested) {
        openFocusConsumedRef.current = true;
        onFocusOnOpenHandled?.();
      }
      return;
    }
    const root = bodyRef.current;
    const doc = root?.ownerDocument;
    if (
      !openFocusRequested &&
      doc?.activeElement &&
      root?.contains(doc.activeElement) &&
      doc.activeElement !== doc.body
    ) {
      autoFocusedNoteRef.current = focusNoteId;
      return;
    }
    autoFocusedNoteRef.current = focusNoteId;
    requestFieldFocus(first.name, (fields[first.name] ?? "").length);
    if (openFocusRequested) {
      openFocusConsumedRef.current = true;
      onFocusOnOpenHandled?.();
    }
  }, [
    active,
    busy,
    collapsedFields,
    embedded,
    fields,
    focusOnOpen,
    ioMaskEditorVisible,
    isImageOcclusion,
    onFocusOnOpenHandled,
    ready,
    requestFieldFocus,
    selectedNote,
    selectedType,
    visibleFields,
  ]);

  const supportsOptions =
    selectedType?.kind === "multiple_choice" && choiceSpec === null;
  const cards = useMemo(() => previewCards(selectedType, fields), [fields, selectedType]);
  const activeCard = cards[Math.min(previewIndex, Math.max(0, cards.length - 1))];
  const activeSavedCard = useMemo(
    () =>
      selectedNote && activeCard
        ? matchSavedCard(selectedNote.cards, activeCard)
        : null,
    [activeCard, selectedNote],
  );
  const activeSavedCardId = activeSavedCard?.card_id ?? null;
  const activeFlag = activeSavedCardId
    ? cardFlags[activeSavedCardId] ?? 0
    : 0;
  const activeSuspended = activeSavedCardId
    ? cardSuspensions[activeSavedCardId] ?? false
    : false;
  const activeBuried = activeSavedCardId
    ? cardBurials[activeSavedCardId] ?? false
    : false;
  const preview = useMemo(() => {
    const deck = deckById.get(deckId);
    return renderPreview(selectedType, activeCard, fields, options, {
      deckPath: deck ? deckPathLabel(deck, deckById) : "Deck",
      tags: parseTagList(tagsText),
      cardFlag: activeFlag,
      cardId: activeSavedCardId ?? "0",
    });
  }, [
    activeCard,
    activeFlag,
    activeSavedCardId,
    deckById,
    deckId,
    fields,
    options,
    selectedType,
    tagsText,
  ]);
  const previewFrontChoices = useMemo(
    () => preview.choices.map((row) => ({ ...row, isCorrect: undefined })),
    [preview.choices],
  );
  const previewTemplateName = useMemo(() => {
    const template = selectedType?.templates.find(
      (entry) => entry.key === activeCard?.templateKey,
    );
    return template?.name ?? activeCard?.label ?? "";
  }, [activeCard, selectedType]);
  // The live preview applies the active card template's CSS (ADR 0040), the
  // same styles scoped to the review card, so the pane renders what Review
  // renders. The Preview window applies the same scoped styles.
  const previewCss = useMemo(() => {
    const template =
      selectedType?.templates.find(
        (entry) => entry.key === activeCard?.templateKey,
      ) ?? selectedType?.templates[0];
    const kind = String(
      template?.render.kind ?? selectedType?.kind ?? "basic",
    );
    return scopedCardCss(
      String(template?.render.css ?? ""),
      kind,
      styles.previewScope,
    );
  }, [activeCard, selectedType]);

  /** Focus returns to the Preview trigger when the floating window closes. */
  useEffect(() => {
    if (!previewOpen && previewWasOpenRef.current) {
      previewTriggerRef.current?.focus();
    }
    previewWasOpenRef.current = previewOpen;
  }, [previewOpen]);

  const closePreview = useCallback(() => setPreviewOpen(false), []);

  // Delete belongs beside the pane controls in the top bar, not in the
  // Open/New/Save/Close row at the bottom.
  const deleteNoteButton =
    mode === "edit" ? (
      <button
        className={styles.danger}
        type="button"
        onClick={() => void removeNote()}
        disabled={busy}
      >
        {confirmDelete ? "Confirm delete note" : "Delete note"}
      </button>
    ) : null;
  const exportNoteMenu =
    mode === "edit" && selectedNote ? (
      <ExportMenu
        label="Export"
        disabled={busy}
        onExport={(format) => exportNote(format)}
      />
    ) : null;
  const choiceError = useMemo(() => {
    if (!choiceSpec || !selectedType) {
      return null;
    }
    const missing = selectedType.fields.filter(
      (field) => field.required && !(fields[field.name] ?? "").trim(),
    );
    if (missing.length > 0) {
      return `${missing.map((field) => field.name).join(", ")} required.`;
    }
    const letters = choiceLetters(fields[choiceSpec.correctField] ?? "");
    if (letters.length === 0) {
      return "Mark the correct answer with a radio button.";
    }
    if (!selectedType.allows_multiple_correct && letters.length !== 1) {
      return "This note type accepts one correct answer.";
    }
    const texts = choiceSpec.fields
      .map((name) => {
        const number = choiceNumber(name);
        return number === null
          ? ""
          : stripChoicePrefix(fields[name] ?? "", number).trim().toLowerCase();
      })
      .filter(Boolean);
    if (new Set(texts).size !== texts.length) {
      return "Choice text must be unique.";
    }
    return null;
  }, [choiceSpec, fields, selectedType]);
  // Close warns only when there is work the user would lose. A just-opened
  // editor (or one whose values match the saved note) closes immediately.
  const dirty = useMemo(() => {
    if (mode === "edit" && selectedNote) {
      if (typeKey !== selectedNote.note_type) {
        return true;
      }
      if (deckId !== selectedNote.deck_id) {
        return true;
      }
      if (!sameFields(fields, selectedNote.fields)) {
        return true;
      }
      if (!sameTagList(parseTagList(tagsText), selectedNote.tags)) {
        return true;
      }
      if (importance !== selectedNote.importance_tier) {
        return true;
      }
      if ((retention ?? null) !== (selectedNote.retention_override ?? null)) {
        return true;
      }
      return supportsOptions && !sameOptions(options, selectedNote.options);
    }
    return (
      Object.values(fields).some((value) => value.trim() !== "") ||
      tagsText.trim() !== "" ||
      (supportsOptions && options.some((option) => option.text.trim() !== ""))
    );
  }, [
    deckId,
    fields,
    mode,
    options,
    importance,
    retention,
    selectedNote,
    supportsOptions,
    tagsText,
    typeKey,
  ]);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const dirtyRegistration = useId();
  useEffect(() => {
    setEditorDirty(dirtyRegistration, dirty);
    return () => setEditorDirty(dirtyRegistration, false);
  }, [dirty, dirtyRegistration]);
  // The assistant reads this only when the learner asks. The Notes panel is the
  // only host that publishes it; a visible unfocused pane still counts.
  const editingNoteOwner = useMemo(() => Symbol("editing-note-subject"), []);
  const editingNoteSubject = useMemo<EditingNoteSubject | null>(() => {
    if (!assistantContext || mode !== "edit" || !selectedNote) {
      return null;
    }
    const name = selectedType?.name ?? selectedNote.note_type;
    return {
      noteId: selectedNote.note_id,
      noteTypeKey: selectedType?.key ?? selectedNote.note_type,
      noteTypeName: name,
      fieldNames: selectedType?.fields.map((field) => field.name) ?? [],
      label: name,
      dirty,
    };
  }, [assistantContext, dirty, mode, selectedNote, selectedType]);

  useEffect(() => {
    if (!editingNoteSubject) {
      clearEditingNoteSubject(editingNoteOwner);
      return;
    }
    setEditingNoteSubject(editingNoteOwner, editingNoteSubject);
    return () => clearEditingNoteSubject(editingNoteOwner);
  }, [editingNoteOwner, editingNoteSubject]);

  const focusedFieldDef = selectedType?.fields.find(
    (field) => field.name === focusedField,
  );
  const selectedFont = focusedFieldDef?.font_name ?? "Segoe UI";
  const selectedFontSize = focusedFieldDef?.font_size ?? 13;
  const importanceLabel = (() => {
    if (importance === null) {
      return "Default (c)";
    }
    const entry = labels.find((label) => label.tier === importance);
    return entry ? `${entry.label} (${entry.value.toFixed(1)})` : importance;
  })();
  const overridingCards = selectedNote
    ? selectedNote.cards.filter((card) => card.importance_source === "card")
        .length
    : 0;
  const totalCards = selectedNote?.cards.length ?? 0;
  const selectedDeck = deckId ? deckById.get(deckId) : undefined;
  const deckLabel = selectedDeck
    ? deckPathLabel(selectedDeck, deckById)
    : "Choose a deck…";
  const cardTypeLabel = activeCard?.label ?? "No card";

  const applyReferenceData = useCallback((data: ReferenceData) => {
    setNoteTypes(data.types);
    setDecks(data.decks);
    setLabels(
      data.labels.length ? data.labels : DEFAULT_IMPORTANCE_LABELS,
    );
    setTags(data.tags);
    setRetentionOptions(
      data.retentionOptions.length
        ? data.retentionOptions
        : DEFAULT_RETENTION_OPTIONS,
    );
  }, []);

  const refreshReferenceData = useCallback(
    async (maxAgeMs = 0) => {
      const data = await ensureReferenceData(client, { maxAgeMs });
      applyReferenceData(data);
      return { types: data.types, deckList: data.decks };
    },
    [applyReferenceData, client],
  );

  const beginNew = useCallback(
    (
      typeList: NoteTypeOut[],
      deckList: DeckOut[],
      nextTypeKey?: string,
      nextDeckId?: string,
    ) => {
      const type =
        typeList.find((candidate) => candidate.key === nextTypeKey) ?? typeList[0];
      const key = type?.key ?? "basic";
      const empty: Record<string, string> = {};
      for (const field of type?.fields ?? []) {
        empty[field.name] = "";
      }
      const preferredDeck =
        nextDeckId && deckList.some((deck) => deck.deck_id === nextDeckId)
          ? nextDeckId
          : "";
      typeDraftsRef.current = {};
      setMode("new");
      setSelectedNote(null);
      setTypeKey(key);
      setDeckId(preferredDeck);
      resetFieldHistory();
      setSourceFields({});
      replaceFields(empty);
      setOptions(type?.kind === "multiple_choice" ? defaultOptions() : []);
      setTagsText("");
      setImportance(null);
      setNoteImportance(null);
      setRetention(null);
      setRetentionMixed(false);
      setRetentionTouched(false);
      setPreviewIndex(0);
      setPreviewFace("front");
      setFocusedField(null);
      // A fresh note is a fresh focus session: the open effect puts the caret
      // in its first field even if the previous draft was already new.
      autoFocusedNoteRef.current = null;
      visitedFieldsRef.current = {};
      setIoMaskEditorVisible(true);
      setIoResetGeneration((value) => value + 1);
      setConfirmDelete(false);
      setError(null);
      setCaptureNotice(null);
      setTypeManuallyChosen(false);
    },
    [replaceFields, resetFieldHistory],
  );

  /** Start a new note with a Quick Note draft already in its fields. */
  const beginNewSeeded = useCallback(
    (
      typeList: NoteTypeOut[],
      deckList: DeckOut[],
      seed: NoteEditorComposeSeed,
    ) => {
      if (!typeList.some((candidate) => candidate.key === seed.typeKey)) {
        // A deleted or renamed type would leave the seed keys orphaned.
        beginNew(typeList, deckList, undefined, seed.deckId);
        return;
      }
      beginNew(typeList, deckList, seed.typeKey, seed.deckId);
      replaceFields(seed.fields);
      setTagsText(formatTagList(seed.tags));
      setTypeManuallyChosen(true);
    },
    [beginNew, replaceFields],
  );

  /** Read flags, suspension, and burial for every card in the loaded note. */
  const refreshCardState = useCallback(
    async (cardsToRead: readonly CardOut[]) => {
      const version = ++flagRequestRef.current;
      const results = await Promise.allSettled(
        cardsToRead.map(async (card) => {
          const [flag, suspension, burial] = await Promise.all([
            client.getCardFlag(card.card_id),
            client.getCardSuspension(card.card_id),
            client.getCardBurial(card.card_id),
          ]);
          return {
            flag: flag.flag,
            suspended: suspension.suspended,
            buried: burial.buried,
          };
        }),
      );
      if (version !== flagRequestRef.current) {
        return;
      }
      setCardFlags((current) => {
        const next: Record<string, number> = {};
        cardsToRead.forEach((card, index) => {
          const result = results[index];
          next[card.card_id] =
            result?.status === "fulfilled"
              ? result.value.flag
              : current[card.card_id] ?? 0;
        });
        return next;
      });
      setCardSuspensions((current) => {
        const next: Record<string, boolean> = {};
        cardsToRead.forEach((card, index) => {
          const result = results[index];
          next[card.card_id] =
            result?.status === "fulfilled"
              ? result.value.suspended
              : current[card.card_id] ?? false;
        });
        return next;
      });
      setCardBurials((current) => {
        const next: Record<string, boolean> = {};
        cardsToRead.forEach((card, index) => {
          const result = results[index];
          next[card.card_id] =
            result?.status === "fulfilled"
              ? result.value.buried
              : current[card.card_id] ?? false;
        });
        return next;
      });
    },
    [client],
  );

  useEffect(() => {
    if (!selectedNote) {
      flagRequestRef.current += 1;
      cardStateKeyRef.current = null;
      setCardFlags({});
      setCardSuspensions({});
      setCardBurials({});
      return;
    }
    // Editing content returns a new note object but keeps each card's state.
    // Read again only when the note or its set of cards changed.
    const key = `${selectedNote.note_id}|${selectedNote.cards
      .map((card) => card.card_id)
      .sort()
      .join(",")}`;
    if (cardStateKeyRef.current === key) {
      return;
    }
    cardStateKeyRef.current = key;
    void refreshCardState(selectedNote.cards);
  }, [refreshCardState, selectedNote]);

  const startEdit = useCallback((note: NoteOut) => {
    typeDraftsRef.current = {};
    setMode("edit");
    setSelectedNote(note);
    setTypeKey(note.note_type);
    setDeckId(note.deck_id);
    resetFieldHistory();
    setSourceFields({});
    replaceFields({ ...note.fields });
    setOptions(
      note.options.map((option) => ({
        option_id: option.option_id,
        text: option.text,
        is_correct: option.is_correct,
      })),
    );
    setTagsText(formatTagList(note.tags));
    setImportance(note.importance_tier);
    setRetention(note.retention_override);
    setRetentionMixed(note.retention_mixed);
    setRetentionTouched(false);
    setPreviewIndex(0);
    setPreviewFace("front");
    setFocusedField(null);
    setIoMaskEditorVisible(true);
    setIoResetGeneration((value) => value + 1);
    setConfirmDelete(false);
    setError(null);
    setCaptureNotice(null);
    setTypeManuallyChosen(false);
  }, [replaceFields, resetFieldHistory]);

  // A save returns a new note object even for a text-only edit. Key the read on
  // what the resolved importance actually depends on so saving does not add a
  // round trip that cannot change the result.
  const noteImportanceKey = selectedNote
    ? `${selectedNote.note_id}|${selectedNote.importance_tier ?? ""}`
    : "";
  useEffect(() => {
    if (!selectedNote) {
      setNoteImportance(null);
      return;
    }
    let active = true;
    client
      .getNoteImportance(selectedNote.note_id)
      .then((result) => {
        if (active) {
          setNoteImportance(result);
        }
      })
      .catch(() => {
        if (active) {
          setNoteImportance(null);
        }
      });
    return () => {
      active = false;
    };
  }, [client, noteImportanceKey]);

  const loadNote = useCallback(
    (noteId: string) => {
      void client
        .getNote(noteId)
        .then((note) => {
          startEdit(note);
        })
        .catch((caught: unknown) => {
          setError(
            caught instanceof Error ? caught.message : "Could not open the note.",
          );
        });
    },
    [client, startEdit],
  );

  /** Replace a seeded note only with a newer read the user has not edited. */
  const applyFreshNote = useCallback(
    (fresh: NoteOut, seed: NoteOut | null) => {
      if (seed === null || fresh.revision === seed.revision) {
        return;
      }
      if (draftTouchedRef.current || dirtyRef.current) {
        setNotice("This note changed elsewhere; your draft was kept.");
        return;
      }
      startEdit(fresh);
    },
    [startEdit],
  );

  useEffect(() => {
    let active = true;
    const seed = initialNoteId ? readNoteEditorSeed(initialNoteId) : null;
    const composeSeed = initialComposeToken
      ? readNoteEditorComposeSeed(initialComposeToken)
      : null;
    const cached = readReferenceData(client);
    // Fields come from the note type; if the cached types do not contain the
    // seeded type, the `beginNew` fallback would discard the seeded note.
    const cacheFitsSeed =
      cached !== null &&
      (seed === null ||
        cached.types.some((type) => type.key === seed.note_type));
    const notePromise = initialNoteId
      ? client.getNote(initialNoteId).catch((caught: unknown) => {
          // A seeded view already satisfies the open; keep it on a failed read.
          if (seed === null) {
            setError(
              caught instanceof Error ? caught.message : "Could not open the note.",
            );
          }
          return null;
        })
      : null;
    const revalidateReferences = () => {
      void refreshReferenceData(10_000).catch(() => undefined);
    };

    if (cacheFitsSeed && seed !== null) {
      // Warm, safe path: paint the note now, refresh behind it.
      applyReferenceData(cached);
      startEdit(seed);
      setReady(true);
      void notePromise
        ?.then((fresh) => {
          if (active && fresh) {
            applyFreshNote(fresh, seed);
          }
        })
        .finally(clearNoteEditorSeed);
      revalidateReferences();
      return () => {
        active = false;
      };
    }

    if (cacheFitsSeed && initialNoteId !== null && seed === null) {
      // Warm note open without a seed: only the note read remains.
      applyReferenceData(cached);
      void (async () => {
        const fresh = notePromise ? await notePromise : null;
        if (!active) {
          return;
        }
        if (
          fresh &&
          !cached.types.some((type) => type.key === fresh.note_type)
        ) {
          // A type created since the snapshot would trip the beginNew
          // fallback and wipe the note; refresh before painting it.
          try {
            applyReferenceData(
              await ensureReferenceData(client, { maxAgeMs: 0 }),
            );
          } catch {
            // Fall through with the cached list; the note read decides.
          }
          if (!active) {
            return;
          }
        }
        if (fresh) {
          startEdit(fresh);
        }
        setReady(true);
      })();
      revalidateReferences();
      return () => {
        active = false;
      };
    }

    if (cacheFitsSeed && initialNoteId === null) {
      applyReferenceData(cached);
      if (composeSeed) {
        beginNewSeeded(cached.types, cached.decks, composeSeed);
      } else {
        beginNew(cached.types, cached.decks, undefined, initialDeckId);
      }
      setReady(true);
      revalidateReferences();
      return () => {
        active = false;
      };
    }

    // Cold start (or the cache lacks the seeded type): the note and reference
    // reads run together; wait for references before painting the fields.
    (async () => {
      try {
        const [refs, fresh] = await Promise.all([
          refreshReferenceData(),
          notePromise ?? Promise.resolve(null),
        ]);
        if (!active) {
          return;
        }
        if (initialNoteId !== null) {
          if (seed !== null) {
            startEdit(seed);
          }
          if (fresh && (seed === null || fresh.revision !== seed.revision)) {
            startEdit(fresh);
          }
        } else if (composeSeed) {
          beginNewSeeded(refs.types, refs.deckList, composeSeed);
        } else {
          beginNew(refs.types, refs.deckList, undefined, initialDeckId);
        }
        setReady(true);
        clearNoteEditorSeed();
      } catch (caught) {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Could not load the library.",
          );
          setReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [
    applyFreshNote,
    applyReferenceData,
    beginNew,
    beginNewSeeded,
    client,
    initialComposeToken,
    initialDeckId,
    initialNoteId,
    refreshReferenceData,
    startEdit,
  ]);

  // The compose seed is content; drop it once the editor applied it. This runs
  // after the mount effect so StrictMode's double invocation still sees it.
  useEffect(() => {
    if (ready && initialComposeToken) {
      clearNoteEditorComposeSeed(initialComposeToken);
    }
  }, [ready, initialComposeToken]);

  // The Settings toggle is a profile-local preference; every open editor reacts
  // without waiting for a server settings refresh.
  useEffect(
    () =>
      subscribeTagSuggestionPrefs(() =>
        setTagSuggestionPrefs(getTagSuggestionPrefs()),
      ),
    [],
  );

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void refreshReferenceData().catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Could not refresh the library.",
          );
        }
      });
    };
    const offLibrary = events.on("library.changed", refresh);
    const offDecks = events.on("decks.changed", refresh);
    const offSettings = events.on("settings.changed", refresh);
    const offEdit = events.on("note.edit", ({ noteId }) => loadNote(noteId));
    const offAdd = events.on(
      "note.add",
      ({ deckId: requested, draftToken }) => {
        if (instance?.type !== "notes") {
          return;
        }
        const compose = draftToken
          ? readNoteEditorComposeSeed(draftToken)
          : null;
        if (compose) {
          beginNewSeeded(noteTypes, decks, compose);
          if (draftToken) {
            clearNoteEditorComposeSeed(draftToken);
          }
          return;
        }
        beginNew(noteTypes, decks, undefined, requested ?? deckId);
      },
    );
    return () => {
      active = false;
      offLibrary();
      offDecks();
      offSettings();
      offEdit();
      offAdd();
    };
  }, [
    beginNew,
    beginNewSeeded,
    deckId,
    decks,
    events,
    instance?.type,
    loadNote,
    noteTypes,
    refreshReferenceData,
  ]);

  // Other surfaces can change a card's flag while the editor stays open. The
  // note itself is not reloaded, so an unsaved draft survives.
  useEffect(() => {
    if (!selectedNote) {
      return;
    }
    return events.on("cards.changed", () => {
      void refreshCardState(selectedNote.cards);
    });
  }, [events, refreshCardState, selectedNote]);

  // A Browser row can name the saved card to open. Apply that once per
  // (note, card) pair so a later Card type change is not overridden.
  useEffect(() => {
    if (!initialCardId || !selectedNote) {
      return;
    }
    const applied = appliedInitialCardRef.current;
    if (
      applied?.noteId === selectedNote.note_id &&
      applied.cardId === initialCardId
    ) {
      return;
    }
    const saved = selectedNote.cards.find(
      (card) => card.card_id === initialCardId,
    );
    if (!saved) {
      return;
    }
    const index = previewIndexForSavedCard(cards, saved);
    if (index < 0) {
      return;
    }
    appliedInitialCardRef.current = {
      noteId: selectedNote.note_id,
      cardId: initialCardId,
    };
    setPreviewIndex(index);
    setPreviewFace("front");
  }, [cards, initialCardId, selectedNote]);

  useEffect(() => {
    if (!selectedNote) {
      return;
    }
    onActiveCardChange?.(activeSavedCardId);
  }, [activeSavedCardId, onActiveCardChange, selectedNote]);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      // The ⋯ menus own their own dismissal; a dialog opened from one (Open
      // note…) must not be torn down by the click that lands inside it.
      if (
        !target?.closest(`.${styles.chipWrap}`) &&
        !target?.closest("[data-editor-popover]") &&
        !target?.closest(`.${styles.dialogBackdrop}`)
      ) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openMenu]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    // A note type can disappear while the manager is open (deleted or hidden).
    if (ready && noteTypes.length > 0 && !selectedType) {
      beginNew(noteTypes, decks, undefined, deckId);
    }
  }, [beginNew, deckId, decks, noteTypes, ready, selectedType]);

  function snapshotTypeDraft(): void {
    typeDraftsRef.current[typeKey] = {
      fields: { ...fields },
      options: options.map((option) => ({ ...option })),
    };
  }

  function typeChangeBlocked(target: NoteTypeOut): string | null {
    if (mode !== "edit" || !selectedNote || !selectedType) {
      return null;
    }
    return noteTypeChangeBlocked(selectedType, target);
  }

  function sanitizeCorrectForType(
    target: NoteTypeOut,
    values: Record<string, string>,
  ): Record<string, string> {
    // A single-answer target keeps at most one mark. The multi-answer source's
    // full set stays in its own per-type draft, so switching back restores it.
    const spec = choiceSpecOf(target);
    if (!spec || target.allows_multiple_correct) {
      return values;
    }
    const letters = choiceLetters(values[spec.correctField] ?? "");
    return {
      ...values,
      [spec.correctField]: letters[0] ?? "",
    };
  }

  function applyTypeChange(nextKey: string): void {
    const target = noteTypes.find((candidate) => candidate.key === nextKey);
    if (!target) {
      return;
    }
    snapshotTypeDraft();
    const saved = typeDraftsRef.current[nextKey];
    const mapped = saved
      ? { ...saved.fields }
      : mapFieldsPositionally(selectedType, target, fields);
    let nextFields = sanitizeCorrectForType(target, mapped);
    if (target.kind === "cloze" && getCapturePreferences().clozeSugar) {
      const primary = primaryCaptureFieldName(target);
      if (primary) {
        const converted = parseCaptureSyntax(nextFields[primary] ?? "", {
          cloze: true,
          split: false,
        });
        if (converted.changed) {
          nextFields = { ...nextFields, [primary]: converted.text };
        }
      }
    }
    const nextOptions = saved
      ? saved.options.map((option) => ({ ...option }))
      : target.kind === "multiple_choice"
        ? defaultOptions()
        : [];
    setTypeKey(nextKey);
    resetFieldHistory();
    setSourceFields({});
    replaceFields(nextFields);
    setOptions(nextOptions);
    setPreviewIndex(0);
    setPreviewFace("front");
    setFocusedField(null);
    setIoMaskEditorVisible(true);
    setIoResetGeneration((value) => value + 1);
    setError(null);
  }

  function requestTypeChange(nextKey: string): boolean {
    if (nextKey === typeKey) {
      return false;
    }
    const target = noteTypes.find((candidate) => candidate.key === nextKey);
    if (!target) {
      return false;
    }
    const blocked = typeChangeBlocked(target);
    if (blocked) {
      setError(blocked);
      return false;
    }
    setTypeManuallyChosen(true);
    setCaptureNotice(null);
    // A new note can switch freely; the per-type drafts keep the values. A
    // saved note needs the positional warning before the change is staged.
    if (mode !== "edit" || !selectedNote) {
      applyTypeChange(nextKey);
      return false;
    }
    const dropped = droppedPositionalValues(selectedType, target, fields);
    const crossToMc =
      selectedType?.kind !== "multiple_choice" &&
      target.kind === "multiple_choice";
    if (
      target.fields.length !== (selectedType?.fields.length ?? 0) ||
      dropped.length > 0 ||
      crossToMc
    ) {
      setPendingTypeChange(nextKey);
      return true;
    }
    applyTypeChange(nextKey);
    return false;
  }

  function switchToClozeCapture(value: string, auto: boolean): void {
    if (!selectedType) {
      return;
    }
    const target =
      selectedType.kind === "cloze"
        ? selectedType
        : captureClozeType(noteTypes, selectedType);
    if (!target || target.kind !== "cloze") {
      return;
    }
    const sourceField = primaryCaptureFieldName(selectedType);
    const targetField = primaryCaptureFieldName(target);
    if (!sourceField || !targetField) {
      return;
    }
    const converted = parseCaptureSyntax(value, {
      cloze: true,
      split: false,
    });
    if (!converted.changed) {
      return;
    }
    const current = { ...fieldsRef.current, [sourceField]: value };
    typeDraftsRef.current[typeKey] = {
      fields: current,
      options: options.map((option) => ({ ...option })),
    };
    const mapped = mapFieldsPositionally(selectedType, target, current);
    const firstTargetField = orderedNoteTypeFields(target)[0]?.name;
    if (
      firstTargetField &&
      firstTargetField !== targetField &&
      mapped[firstTargetField] === value
    ) {
      mapped[firstTargetField] = "";
    }
    mapped[targetField] = converted.text;
    const previousTypeKey = typeKey;
    setTypeKey(target.key);
    resetFieldHistory();
    setSourceFields({});
    replaceFields(mapped);
    setOptions([]);
    setPreviewIndex(0);
    setPreviewFace("front");
    setFocusedField(null);
    setIoMaskEditorVisible(true);
    setIoResetGeneration((generation) => generation + 1);
    setError(null);
    setTypeManuallyChosen(!auto);
    setCaptureNotice(
      auto ? { kind: "auto-switch", previousTypeKey } : null,
    );
    requestFieldFocus(
      targetField,
      converted.cursor ?? converted.text.length,
    );
  }

  function handleFieldCapture(
    fieldName: string,
    value: string,
    cursor: number | null,
    source: "change" | "paste",
  ): boolean {
    if (!selectedType || !isCaptureShortcutType(selectedType)) {
      return false;
    }
    const primary = primaryCaptureFieldName(selectedType);
    if (!primary || fieldName !== primary) {
      return false;
    }
    const prefs = getCapturePreferences();
    if (!value.includes("==") && !value.includes("::")) {
      setCaptureNotice((current) =>
        current?.kind === "auto-switch" ? current : null,
      );
    }
    if (!prefs.clozeSugar && !prefs.splitShortcut) {
      return false;
    }
    const detection = parseCaptureSyntax(value, {
      cloze: false,
      split: false,
    });
    if (detection.detectedCloze) {
      if (!prefs.clozeSugar) {
        return false;
      }
      if (selectedType.kind === "cloze") {
        const converted = parseCaptureSyntax(value, {
          cloze: true,
          split: false,
          cursor,
        });
        if (!converted.changed) {
          return false;
        }
        commitFields(
          (current) => ({ ...current, [fieldName]: converted.text }),
          { boundary: true },
        );
        setCaptureNotice(null);
        if (converted.cursor !== null) {
          requestFieldFocus(fieldName, converted.cursor);
        }
        return true;
      }
      const clozeType = captureClozeType(noteTypes, selectedType);
      if (!clozeType) {
        setCaptureNotice({ kind: "no-cloze" });
        return false;
      }
      if (mode !== "new") {
        setCaptureNotice({ kind: "edit-type" });
        return false;
      }
      const otherFilled = Object.entries(fieldsRef.current).some(
        ([name, text]) => name !== fieldName && text.trim() !== "",
      );
      if (typeManuallyChosen || otherFilled) {
        setCaptureNotice({ kind: "manual" });
        return false;
      }
      switchToClozeCapture(value, true);
      return true;
    }
    if (!prefs.splitShortcut || source === "change") {
      return false;
    }
    const second = secondaryCaptureFieldName(selectedType);
    if (!second) {
      return false;
    }
    const split = parseCaptureSyntax(value, {
      cloze: false,
      split: true,
      cursor,
    });
    const parts = split.split;
    if (!parts) {
      if (split.detectedSplit) {
        setCaptureNotice({ kind: "answer" });
      }
      return false;
    }
    if ((fieldsRef.current[second] ?? "").trim() !== "") {
      setCaptureNotice({ kind: "answer" });
      return false;
    }
    commitFields(
      (current) => ({
        ...current,
        [fieldName]: parts.front,
        [second]: parts.back,
      }),
      { boundary: true },
    );
    setCaptureNotice(null);
    requestFieldFocus(fieldName, parts.front.length);
    return true;
  }

  function handleFieldPaste(
    fieldName: string,
    target: { start: number; end: number; snapshot: string },
    text: string,
  ): boolean {
    const normalized = normalizePastedDollarMath(text);
    const changed = normalized !== text;
    if (!selectedType || !isCaptureShortcutType(selectedType)) {
      if (changed) {
        insertAtCapturedSelection({ field: fieldName, ...target }, normalized);
        return true;
      }
      return false;
    }
    const primary = primaryCaptureFieldName(selectedType);
    if (!primary || fieldName !== primary) {
      if (changed) {
        insertAtCapturedSelection({ field: fieldName, ...target }, normalized);
        return true;
      }
      return false;
    }
    const next = `${target.snapshot.slice(0, target.start)}${normalized}${
      target.snapshot.slice(target.end)
    }`;
    const handled = handleFieldCapture(
      fieldName,
      next,
      target.start + normalized.length,
      "paste",
    );
    if (!handled && changed) {
      insertAtCapturedSelection({ field: fieldName, ...target }, normalized);
      return true;
    }
    return handled;
  }

  function handleFieldPasteHtml(
    fieldName: string,
    target: { start: number; end: number; snapshot: string },
    html: string,
  ): boolean {
    const result = extractPastedDiagrams(html);
    if (result.status === "none") {
      const markdown = pastedHtmlToMarkdown(html);
      if (markdown === null) {
        return false;
      }
      const normalized = normalizePastedDollarMath(markdown);
      if (handleFieldPaste(fieldName, target, normalized)) {
        return true;
      }
      insertAtCapturedSelection({ field: fieldName, ...target }, normalized);
      return true;
    }
    if (result.files.length > 0) {
      insertMediaFromFiles(fieldName, target, result.files);
    } else {
      events.emit("status.hint", {
        text:
          "That diagram could not be captured. Copy it as an image or save " +
          "it and paste the file.",
      });
    }
    return true;
  }

  function captureNoticeMessage(notice: CaptureNotice): string {
    switch (notice.kind) {
      case "auto-switch":
        return "Switched to Cloze for the ==...== shortcut.";
      case "manual":
        return "Cloze syntax detected. Switch to Cloze to use it.";
      case "edit-type":
        return "Choose the Cloze note type to use the ==...== shortcut.";
      case "no-cloze":
        return "Cloze syntax needs a Cloze note type.";
      case "answer":
        return "The shortcut was left as text because the next field is not empty.";
    }
  }

  function updateOption(index: number, patch: Partial<OptionDraft>) {
    setOptions((current) =>
      current.map((option, position) =>
        position === index ? { ...option, ...patch } : option,
      ),
    );
  }

  function correctLettersOfCurrent(): string[] {
    if (!choiceSpec) {
      return [];
    }
    return choiceLetters(fieldsRef.current[choiceSpec.correctField] ?? "");
  }

  function writeCorrectLetters(letters: string[]): void {
    if (!choiceSpec) {
      return;
    }
    const canonical = [...new Set(letters)].sort().join(",");
    commitFields(
      (current) => ({
        ...current,
        [choiceSpec.correctField]: canonical,
      }),
      { boundary: true },
    );
  }

  function selectCorrectLetter(letter: string): void {
    if (!choiceSpec) {
      return;
    }
    if (selectedType?.allows_multiple_correct) {
      const current = correctLettersOfCurrent();
      writeCorrectLetters(
        current.includes(letter)
          ? current.filter((value) => value !== letter)
          : [...current, letter],
      );
      return;
    }
    writeCorrectLetters([letter]);
  }

  async function save() {
    if (savingRef.current) {
      return;
    }
    if (!selectedType || !deckId) {
      setError("Choose a deck before saving.");
      return;
    }
    // Keep Save clickable even when the draft is invalid so the click can
    // explain what is missing instead of silently doing nothing.
    if (choiceError) {
      setError(choiceError);
      return;
    }
    const prefs = getCapturePreferences();
    const primary = isCaptureShortcutType(selectedType)
      ? primaryCaptureFieldName(selectedType)
      : null;
    if (primary && selectedType.kind === "cloze" && prefs.clozeSugar) {
      const converted = parseCaptureSyntax(
        fieldsRef.current[primary] ?? "",
        { cloze: true, split: false },
      );
      if (converted.changed) {
        commitFields(
          { ...fieldsRef.current, [primary]: converted.text },
          { boundary: true },
        );
      }
    }
    if (primary && prefs.splitShortcut) {
      const second = secondaryCaptureFieldName(selectedType);
      if (second) {
        const split = parseCaptureSyntax(
          fieldsRef.current[primary] ?? "",
          { cloze: false, split: true },
        );
        if (split.split) {
          if ((fieldsRef.current[second] ?? "").trim() !== "") {
            setCaptureNotice({ kind: "answer" });
          } else {
            commitFields(
              {
                ...fieldsRef.current,
                [primary]: split.split.front,
                [second]: split.split.back,
              },
              { boundary: true },
            );
            setCaptureNotice(null);
          }
        }
      }
    }
    savingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const submittedFields = fieldsRef.current;
      const payloadOptions: OptionInput[] = options.map((option) => ({
        text: option.text,
        is_correct: option.is_correct,
        ...(option.option_id ? { option_id: option.option_id } : {}),
      }));
      const cleanTags = parseTagList(tagsText);
      if (mode === "new") {
        const created = await client.createNote({
          note_type: typeKey,
          deck_id: deckId,
          fields: submittedFields,
          options: supportsOptions ? payloadOptions : [],
          tags: cleanTags,
          importance_tier: importance,
          retention_override: retention,
        });
        typeDraftsRef.current = {};
        setSelectedNote(created);
        setMode("edit");
        setTypeKey(created.note_type);
        if (sameFields(fieldsRef.current, submittedFields)) {
          resetFieldHistory();
          replaceFields({ ...created.fields });
        }
        setRetention(created.retention_override);
        setRetentionMixed(created.retention_mixed);
        setRetentionTouched(false);
        events.emit("note.saved", { noteId: created.note_id });
      } else if (selectedNote) {
        const typeChanged = typeKey !== selectedNote.note_type;
        const updated = await client.updateNote(selectedNote.note_id, {
          ...(typeChanged ? { note_type: typeKey } : {}),
          ...(deckId !== selectedNote.deck_id ? { deck_id: deckId } : {}),
          fields: submittedFields,
          ...(supportsOptions ? { options: payloadOptions } : {}),
          tags: cleanTags,
          importance_tier: importance,
          // An edit always applies the selector, including the default (null).
          change_importance: true,
          ...(retentionTouched ? { retention_override: retention } : {}),
        });
        typeDraftsRef.current = {};
        setSelectedNote(updated);
        setTypeKey(updated.note_type);
        if (sameFields(fieldsRef.current, submittedFields)) {
          resetFieldHistory();
          replaceFields({ ...updated.fields });
        }
        setRetention(updated.retention_override);
        setRetentionMixed(updated.retention_mixed);
        setRetentionTouched(false);
        if (typeChanged) {
          events.emit("cards.changed", {});
        }
        events.emit("note.saved", { noteId: updated.note_id });
      }
      setCaptureNotice(null);
      setTypeManuallyChosen(false);
      // Tags and note types are not on the save's critical path, and Workbench
      // already refreshes them on note.saved; share that in-flight batch
      // instead of keeping the editor busy for five unrelated reads.
      void refreshReferenceData().catch(() => undefined);
    } catch (caught) {
      // The save did not land. Keep the draft and let the user decide; do not
      // treat a queued Ctrl+W as a request to close.
      closeAfterSaveRef.current = false;
      setError(caught instanceof Error ? caught.message : "Could not save the note.");
    } finally {
      const ownerDoc = bodyRef.current?.ownerDocument;
      restoreFocusAfterSaveRef.current = Boolean(
        ownerDoc && ownerDoc.activeElement === ownerDoc.body,
      );
      setBusy(false);
    }
  }

  // A mouse save disables the clicked Save button, which drops focus to the
  // document body and leaves Ctrl+S/Ctrl+W unclaimed until the user clicks back
  // in. Put focus on the re-enabled button so the editor keeps the chords.
  useEffect(() => {
    if (busy || !restoreFocusAfterSaveRef.current) {
      return;
    }
    restoreFocusAfterSaveRef.current = false;
    saveButtonRef.current?.focus();
  }, [busy]);

  function closeEditor() {
    setConfirmClose(false);
    if (onClose) {
      onClose();
      return;
    }
    if (embedded) {
      browserControls?.onHide();
      return;
    }
    if (instance?.type === "notes") {
      events.emit("pane.closeRequested", { panelId: instance.id });
    }
  }

  /** Dismiss the topmost editor overlay; returns whether one was open. */
  function closeTopmostOverlay(): boolean {
    if (mediaInsertTarget !== null) {
      closeMediaInsertPicker();
      return true;
    }
    if (mediaMenu !== null) {
      setMediaMenu(null);
      return true;
    }
    if (mediaLinkTarget !== null) {
      closeMediaLinkPicker();
      return true;
    }
    if (fieldsDialog) {
      setFieldsDialog(false);
      return true;
    }
    if (cardsDialog) {
      closeCardsDialog();
      return true;
    }
    if (manageTypesOpen) {
      setManageTypesOpen(false);
      setTypePickerOpen(true);
      return true;
    }
    if (typePickerOpen) {
      closeTypePicker();
      return true;
    }
    if (pendingTypeChange !== null) {
      closePendingTypeChange();
      return true;
    }
    if (confirmClose) {
      dismissConfirmClose();
      return true;
    }
    if (cardInfoOpen) {
      setCardInfoOpen(false);
      actionsTriggerRef.current?.focus();
      return true;
    }
    if (cardTypeOpen) {
      closeCardTypeDialog();
      return true;
    }
    if (deckPickerOpen) {
      closeDeckPicker();
      return true;
    }
    if (newDeckOpen) {
      closeNewDeck();
      return true;
    }
    if (previewOpen) {
      setPreviewOpen(false);
      return true;
    }
    if (flagOpen) {
      setFlagOpen(false);
      flagTriggerRef.current?.focus();
      return true;
    }
    if (openMenu !== null) {
      const trigger =
        openMenu === "properties"
          ? propertiesTriggerRef
          : openMenu === "actions"
            ? actionsTriggerRef
            : null;
      setOpenMenu(null);
      trigger?.current?.focus();
      return true;
    }
    return false;
  }

  /** Dismiss the close confirmation and return focus to the editor. */
  function dismissConfirmClose() {
    refocusAfterConfirmCloseRef.current = true;
    setConfirmClose(false);
  }

  useEffect(() => {
    if (confirmClose || !refocusAfterConfirmCloseRef.current) {
      return;
    }
    refocusAfterConfirmCloseRef.current = false;
    saveButtonRef.current?.focus();
  }, [confirmClose]);

  function requestClose() {
    // A host window's × sits outside an in-place dialog's scrim: close that
    // dialog first instead of stacking the close confirmation over it.
    if (closeTopmostOverlay()) {
      return;
    }
    // Ctrl/Cmd+S then Ctrl/Cmd+W is one intent, not "save, then maybe discard".
    // Wait for the in-flight save and close once its result is committed.
    if (savingRef.current) {
      closeAfterSaveRef.current = true;
      return;
    }
    if (dirty) {
      setConfirmClose(true);
      return;
    }
    closeEditor();
  }

  // Runs after the commit that settles a save: busy is false and `dirty` now
  // reflects the saved note. A queued close then closes silently when the draft
  // is clean, and asks as usual when the user edited while the save was in
  // flight.
  useEffect(() => {
    if (busy) {
      return;
    }
    savingRef.current = false;
    if (!closeAfterSaveRef.current) {
      return;
    }
    closeAfterSaveRef.current = false;
    if (!dirty) {
      closeEditor();
    } else {
      setConfirmClose(true);
    }
  }, [busy, dirty]);

  // The floating card window's × and Escape run this close path, so unsaved
  // edits are confirmed there too. Refreshed each render to keep `dirty` current.
  useEffect(() => {
    if (!closeRequestRef) {
      return;
    }
    closeRequestRef.current = requestClose;
  });

  useEffect(() => {
    if (!closeRequestRef) {
      return;
    }
    return () => {
      closeRequestRef.current = null;
    };
  }, [closeRequestRef]);

  const editorOverlayOpen =
    mediaInsertTarget !== null ||
    mediaMenu !== null ||
    mediaLinkTarget !== null ||
    fieldsDialog ||
    cardsDialog ||
    manageTypesOpen ||
    typePickerOpen ||
    pendingTypeChange !== null ||
    confirmClose ||
    cardInfoOpen ||
    cardTypeOpen ||
    deckPickerOpen ||
    newDeckOpen ||
    flagOpen ||
    openMenu !== null;

  // One Escape/Ctrl+W path for every editor overlay, in both the Notes panel
  // and the floating window: close the topmost one and keep the event from
  // reaching a host window's own Escape-to-close listener. Bind to the editor's
  // owning document so a detached pane closes its own overlays.
  useEffect(() => {
    if (!editorOverlayOpen) {
      return;
    }
    const win = ownerWindowOf(bodyRef.current);
    const doc = win.document;
    const onKeyDown = (event: KeyboardEvent) => {
      const closeChord = isCloseShortcutEvent(event);
      if (
        (event.key !== "Escape" && !closeChord) ||
        event.defaultPrevented
      ) {
        return;
      }
      // Floating windows own the chord through their own stack. This handler
      // is only for the editor's custom overlays above them.
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-floating-window]")) {
        return;
      }
      // NoteTypeDialogs owns Escape for the picker, the manager, and their
      // nested frames (it also stops propagation); leave those to it.
      if (doc.querySelector('[data-testid="note-type-dialog"]')) {
        return;
      }
      if (!closeTopmostOverlay()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    // Capture so a Fields/Cards/picker dialog above a floating Preview closes
    // before the floating-window stack sees the same keypress.
    doc.addEventListener("keydown", onKeyDown, true);
    return () => {
      doc.removeEventListener("keydown", onKeyDown, true);
    };
  }, [
    editorOverlayOpen,
    mediaInsertTarget,
    mediaMenu,
    mediaLinkTarget,
    fieldsDialog,
    cardsDialog,
    manageTypesOpen,
    typePickerOpen,
    pendingTypeChange,
    confirmClose,
    cardInfoOpen,
    cardTypeOpen,
    deckPickerOpen,
    newDeckOpen,
    newDeckOrigin,
    openMenu,
  ]);

  // Field-text undo/redo shortcuts. The listener sits on the editor body so it
  // follows a pane into a popout window; only this editor's own field textareas
  // qualify, leaving Tags, dialogs, and the occlusion canvas alone.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) {
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const fieldEditor = target?.closest<HTMLElement>(
        '[data-field-editor="true"]',
      );
      if (!fieldEditor) {
        return;
      }
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = (key === "z" && event.shiftKey) || key === "y";
      if (!isUndo && !isRedo) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (busy) {
        return;
      }
      const preferred = fieldEditor.dataset.fieldName ?? null;
      if (isUndo) {
        undoFieldEdit(preferred);
      } else {
        redoFieldEdit(preferred);
      }
    };
    root.addEventListener("keydown", onKeyDown, true);
    return () => {
      root.removeEventListener("keydown", onKeyDown, true);
    };
  }, [busy, ready, redoFieldEdit, undoFieldEdit]);

  // Tab moves between field text editors instead of stepping through the
  // per-field header controls. CodeMirror's default keymap leaves Tab to the
  // browser, so this capture handler focuses the adjacent field before native
  // focus movement. A collapsed field has no editor, so its label/toggle is
  // the target. At the edges native Tab continues into the surrounding form.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Tab" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const editor = target?.closest<HTMLElement>(
        '[data-field-editor="true"]',
      );
      const name = editor?.dataset.fieldName;
      if (!name) {
        return;
      }
      const next = adjacentField(
        visibleFields,
        { hidden: Boolean(isImageOcclusion && ioMaskEditorVisible) },
        name,
        event.shiftKey ? -1 : 1,
      );
      if (next === null) {
        return;
      }
      if (collapsedFields[next.name]) {
        const toggle = fieldToggleRefs.current[next.name];
        if (!toggle) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        toggle.focus();
        return;
      }
      const handle = fieldHandles.current[next.name];
      if (!handle) {
        return;
      }
      const firstVisit = visitedFieldsRef.current[next.name] !== true;
      const end = (fieldsRef.current[next.name] ?? "").length;
      event.preventDefault();
      event.stopPropagation();
      handle.focus();
      visitedFieldsRef.current[next.name] = true;
      if (firstVisit) {
        handle.setSelection(end);
      }
    };
    root.addEventListener("keydown", onKeyDown, true);
    return () => {
      root.removeEventListener("keydown", onKeyDown, true);
    };
  }, [
    collapsedFields,
    isImageOcclusion,
    ioMaskEditorVisible,
    ready,
    visibleFields,
  ]);

  // Anki's Toggle Mask Editor shortcut; bound to this editor's owner document so
  // the floating browser-card window works too.
  useEffect(() => {
    if (!isImageOcclusion) {
      return;
    }
    const ownerDocument = bodyRef.current?.ownerDocument ?? document;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        !(event.ctrlKey || event.metaKey) ||
        !event.altKey ||
        !event.shiftKey ||
        event.key.toLowerCase() !== "m"
      ) {
        return;
      }
      // Do not toggle another mounted editor (Notes pane vs. Browser card).
      const active = ownerDocument.activeElement;
      if (
        active &&
        active !== ownerDocument.body &&
        !bodyRef.current?.contains(active)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setIoMaskEditorVisible((visible) => !visible);
      setFocusedField(null);
    };
    ownerDocument.addEventListener("keydown", onKeyDown);
    return () => {
      ownerDocument.removeEventListener("keydown", onKeyDown);
    };
  }, [isImageOcclusion]);

  // Alt+H opens the repetition history for the card currently selected in the
  // preview. Field editors keep ordinary characters, but this chord is not a
  // character-producing one, so it works while authoring.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready || !activeSavedCardId) {
      return;
    }
    const doc = root.ownerDocument;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      const target = event.target as Element | null;
      const active = doc.activeElement;
      if (!root.contains(target) && !(active && root.contains(active))) {
        return;
      }
      if (doc.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      if (
        !resolveReviewHistoryOpenShortcut(
          {
            key: event.key,
            code: event.code,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
            repeat: event.repeat,
            isComposing: event.isComposing,
            altGraph: event.getModifierState?.("AltGraph") ?? false,
            target,
          },
          { allowEditable: true },
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      events.emit("reviewHistory.openRequested", {
        cardId: activeSavedCardId,
        cardLabel: selectedNote ? previewText(selectedNote) : null,
        source: "note-editor",
      });
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [activeSavedCardId, events, ready, selectedNote]);

  // Ctrl/Cmd+S saves the open note (and through it, its cards); Ctrl/Cmd+W
  // runs the same close path as the Close button and its unsaved-changes
  // confirmation. A modal note-type editor handles its own save and close.
  saveRef.current = () => {
    if (!busy && !savingRef.current) {
      void save();
    }
  };
  closeRef.current = requestClose;
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready) {
      return;
    }
    const doc = root.ownerDocument;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      const save = isSaveShortcutEvent(event);
      const close = isCloseShortcutEvent(event);
      if (!save && !close) {
        return;
      }
      const target = eventTargetNode(event.target);
      const activeElement = doc.activeElement;
      if (
        !editorOwnsChordFocus(
          doc,
          root,
          target,
          activeElement,
          active,
          pointerInsideRef.current,
        )
      ) {
        return;
      }
      if (doc.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (save) {
        saveRef.current();
      } else {
        closeRef.current();
      }
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [active, ready]);

  // Track pointer presses so chords still belong to this editor after a click
  // on non-focusable chrome (the Note preview, labels, toolbar chrome) drops
  // focus to the page body or its host container.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready) {
      return;
    }
    const doc = root.ownerDocument;
    const onPointerDown = (event: PointerEvent) => {
      const target = eventTargetNode(event.target);
      pointerInsideRef.current =
        target !== null && root.contains(target);
    };
    doc.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true);
      pointerInsideRef.current = false;
    };
  }, [ready]);

  // F, P, and M open the footer card tools. Alt+letter is the fallback while
  // typing or when the image-occlusion canvas owns the plain key; each shortcut
  // toggles its own menu and any other editor overlay keeps every key.
  cardInfoOpenRef.current = cardInfoOpen;
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready) {
      return;
    }
    const doc = root.ownerDocument;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const activeElement = doc.activeElement;
      const eventInput = {
        key: event.key,
        code: event.code,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        altGraph: event.getModifierState?.("AltGraph") ?? false,
        defaultPrevented: event.defaultPrevented,
      };
      // S closes the card-info dialog it opened; every other key belongs to it.
      if (cardInfoOpenRef.current) {
        if (resolveCardToolShortcut(eventInput)?.tool === "stats") {
          event.preventDefault();
          event.stopPropagation();
          setCardInfoOpen(false);
          actionsTriggerRef.current?.focus();
        }
        return;
      }
      if (doc.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const openMenus = menuOpenRef.current;
      const openTool = openMenus.flagOpen
        ? "flags"
        : openMenus.openMenu === "properties"
          ? "properties"
          : openMenus.openMenu === "actions"
            ? "actions"
            : null;
      const otherOverlayOpen =
        editorOverlayOpen &&
        !(
          openMenus.flagOpen ||
          openMenus.openMenu === "properties" ||
          openMenus.openMenu === "actions"
        );
      const plainUnavailable = Boolean(
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [data-testid='image-occlusion-editor']",
        ),
      );
      const match = resolveCardToolShortcut(eventInput, {
        plainUnavailable,
        otherOverlayOpen,
        openTool,
      });
      if (!match) {
        return;
      }
      // A trio menu is portaled outside the editor root; any key while one is
      // open belongs to this editor (its own letter closes it, another switches
      // menus). Everything else must come from this editor.
      if (!openTool) {
        if (
          !editorOwnsChordFocus(
            doc,
            root,
            target,
            activeElement,
            active,
            pointerInsideRef.current,
          )
        ) {
          return;
        }
      }
      event.preventDefault();
      event.stopPropagation();
      if (match.tool === "stats") {
        if (!activeSavedCard) {
          return;
        }
        setFlagOpen(false);
        setOpenMenu(null);
        setCardInfoOpen(true);
        return;
      }
      if (match.tool === "flags") {
        if (!flagButtonRef.current?.cycleSelection()) {
          setOpenMenu(null);
          setFlagOpen(true);
        }
        return;
      }
      if (match.tool === "properties") {
        if (openMenu === "properties") {
          setOpenMenu(null);
          propertiesTriggerRef.current?.focus();
        } else {
          setFlagOpen(false);
          setPropertiesInitialFocus("importance");
          setOpenMenu("properties");
        }
        return;
      }
      if (openMenu === "actions") {
        setOpenMenu(null);
        actionsTriggerRef.current?.focus();
      } else {
        setFlagOpen(false);
        setOpenMenu("actions");
      }
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [active, editorOverlayOpen, flagOpen, openMenu, ready]);

  /** Delete the loaded note and every card generated from it. */
  async function deleteNoteConfirmed() {
    if (!selectedNote) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.deleteNote(selectedNote.note_id);
      const deletedId = selectedNote.note_id;
      events.emit("note.deleted", { noteId: deletedId });
      events.emit("cards.changed", {});
      await refreshReferenceData().then(({ types, deckList }) => {
        beginNew(types, deckList, undefined, deckId);
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the note.");
    } finally {
      setBusy(false);
    }
  }

  function removeNote() {
    if (!selectedNote) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    void deleteNoteConfirmed();
  }

  async function removeCard(cardDefinitionId: string) {
    setBusy(true);
    setError(null);
    try {
      await client.deleteCardDefinition(cardDefinitionId);
      if (selectedNote) {
        try {
          setSelectedNote(await client.getNote(selectedNote.note_id));
        } catch {
          // Removing the last card also moves the empty note to the bin.
          const deletedId = selectedNote.note_id;
          events.emit("note.deleted", { noteId: deletedId });
          await refreshReferenceData().then(({ types, deckList }) => {
            beginNew(types, deckList, undefined, deckId);
          });
        }
      }
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the card.");
    } finally {
      setBusy(false);
    }
  }

  async function setActiveCardFlag(value: number) {
    if (!activeSavedCardId || flagBusy) {
      return;
    }
    const cardId = activeSavedCardId;
    const previous = cardFlags[cardId] ?? 0;
    const version = ++flagRequestRef.current;
    setCardFlags((current) => ({ ...current, [cardId]: value }));
    setFlagBusy(true);
    setError(null);
    try {
      const result = await client.setCardFlag(cardId, { flag: value });
      if (version === flagRequestRef.current) {
        setCardFlags((current) => ({ ...current, [cardId]: result.flag }));
      }
      if (value > 0) {
        rememberLastFlag(value);
      }
      events.emit("cards.changed", {});
    } catch (caught) {
      if (version === flagRequestRef.current) {
        setCardFlags((current) => ({ ...current, [cardId]: previous }));
      }
      setError(caught instanceof Error ? caught.message : "Could not set the flag.");
    } finally {
      setFlagBusy(false);
    }
  }

  async function setActiveCardSuspended(next: boolean) {
    const cardId = activeSavedCardId;
    if (!cardId || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      if (next) {
        await client.suspendCard(cardId);
      } else {
        await client.unsuspendCard(cardId);
      }
      setCardSuspensions((current) => ({ ...current, [cardId]: next }));
      setNotice(next ? "Card suspended." : "Card unsuspended.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not change the suspension.",
      );
    } finally {
      setCardActionBusy(false);
    }
  }

  async function setActiveCardBuried(next: boolean) {
    const cardId = activeSavedCardId;
    if (!cardId || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      if (next) {
        await client.buryCard(cardId);
      } else {
        await client.unburyCard(cardId);
      }
      setCardBurials((current) => ({ ...current, [cardId]: next }));
      setNotice(next ? "Card buried." : "Card unburied.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not change the burial.",
      );
    } finally {
      setCardActionBusy(false);
    }
  }

  async function resetActiveCard() {
    const cardId = activeSavedCardId;
    const note = selectedNote;
    if (!cardId || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      await client.resetCard(cardId);
      if (note) {
        try {
          setSelectedNote(await client.getNote(note.note_id));
        } catch {
          // The card facts are stale, but the reset itself succeeded.
        }
      }
      setNotice("Card reset to new.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reset the card.");
    } finally {
      setCardActionBusy(false);
    }
  }

  async function copyIdentifier(value: string, label: string) {
    try {
      await ownerWindowOf(bodyRef.current).navigator.clipboard.writeText(value);
      setError(null);
      setNotice(`${label} copied.`);
    } catch {
      setError(`Could not copy the ${label.toLowerCase()}.`);
    }
  }

  function focusEditorField() {
    const first = firstFocusableField(visibleFields, {
      collapsed: collapsedFields,
      hidden: Boolean(isImageOcclusion && ioMaskEditorVisible),
    });
    if (first === null) {
      return;
    }
    visitedFieldsRef.current[first.name] = true;
    requestFieldFocus(first.name, (fields[first.name] ?? "").length);
  }

  async function openRescheduleFor(targetCardId: string | null) {
    if (!targetCardId) {
      return;
    }
    try {
      const context = await client.getCardRescheduleContext(targetCardId);
      setRescheduleCard({
        cardId: targetCardId,
        state: context.state,
        dueDay: context.due_day,
        daysUntilDue: context.days_until_due,
        importanceTier: context.importance_tier,
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not open the reschedule dialog.",
      );
    }
  }

  async function applyReschedule(action: () => Promise<unknown>) {
    const note = selectedNote;
    if (!note || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      await action();
      try {
        setSelectedNote(await client.getNote(note.note_id));
      } catch {
        // The card facts are stale, but the reschedule itself succeeded.
      }
      setNotice("Card rescheduled.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not reschedule the card.",
      );
    } finally {
      setCardActionBusy(false);
    }
  }

  async function deleteActiveCard() {
    const cardId = activeSavedCardId;
    const note = selectedNote;
    if (!cardId || !note || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      await client.deleteCard(cardId);
      try {
        setSelectedNote(await client.getNote(note.note_id));
        setNotice("Card deleted.");
      } catch {
        // Removing the last card also moves the empty note to the bin.
        const deletedId = note.note_id;
        events.emit("note.deleted", { noteId: deletedId });
        await refreshReferenceData().then(({ types, deckList }) => {
          beginNew(types, deckList, undefined, deckId);
        });
      }
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the card.");
    } finally {
      setCardActionBusy(false);
    }
  }

  async function toggleMarkedNote() {
    const note = selectedNote;
    if (!note || cardActionBusy) {
      return;
    }
    const wasMarked = note.tags.includes("marked");
    setCardActionBusy(true);
    setError(null);
    try {
      const result = await client.setNoteMarked(note.note_id, {
        marked: !wasMarked,
      });
      setSelectedNote((current) =>
        current && current.note_id === note.note_id
          ? { ...current, tags: result.tags }
          : current,
      );
      if (sameTagList(parseTagList(tagsText), note.tags)) {
        setTagsText(formatTagList(result.tags));
      }
      setNotice(wasMarked ? "Note unmarked." : "Note marked.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not mark the note.");
    } finally {
      setCardActionBusy(false);
    }
  }

  async function buryActiveNote() {
    const note = selectedNote;
    if (!note || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      await client.buryNote(note.note_id);
      setCardBurials((current) => {
        const next = { ...current };
        for (const card of note.cards) {
          next[card.card_id] = true;
        }
        return next;
      });
      setNotice("Note buried.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not bury the note.");
    } finally {
      setCardActionBusy(false);
    }
  }

  async function toggleSuspendNote() {
    const note = selectedNote;
    if (!note || cardActionBusy) {
      return;
    }
    const nextSuspended = !activeSuspended;
    setCardActionBusy(true);
    setError(null);
    try {
      if (nextSuspended) {
        await client.suspendNote(note.note_id);
      } else {
        await client.unsuspendNote(note.note_id);
      }
      setCardSuspensions((current) => {
        const next = { ...current };
        for (const card of note.cards) {
          next[card.card_id] = nextSuspended;
        }
        return next;
      });
      setNotice(nextSuspended ? "Note suspended." : "Note unsuspended.");
      events.emit("cards.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not change the note suspension.",
      );
    } finally {
      setCardActionBusy(false);
    }
  }

  async function createNoteCopy() {
    const source = selectedNote;
    if (!source || cardActionBusy) {
      return;
    }
    setCardActionBusy(true);
    setError(null);
    try {
      const created = await client.createNote({
        note_type: source.note_type,
        deck_id: source.deck_id,
        fields: { ...source.fields },
        options: source.options.map((option) => ({
          option_id: option.option_id,
          text: option.text,
          is_correct: option.is_correct,
        })),
        tags: [...source.tags],
        importance_tier: source.importance_tier,
      });
      events.emit("cards.changed", {});
      startEdit(created);
      setNotice("Note copied.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy the note.");
    } finally {
      setCardActionBusy(false);
    }
  }

  function openAssistantForCard(prompt: string) {
    const note = selectedNote;
    if (!note || !activeSavedCardId) {
      return;
    }
    events.emit("assistant.openRequested", {
      prompt,
      context: {
        kind: "review_card",
        noteId: note.note_id,
        cardId: activeSavedCardId,
        deckId: note.deck_id,
        label: `${selectedType?.name ?? note.note_type} · ${cardTypeLabel}`,
      },
    });
  }

  function openDeckOptionsFromMenu() {
    if (!selectedNote) {
      return;
    }
    events.emit("deck.optionsWindowRequested", {
      deckId: selectedNote.deck_id,
      panelId: deckOptionsPanelId,
    });
  }

  /**
   * The card's stored importance, with the tier that supplied it. The draft
   * note tier in the properties menu may not be saved yet, so it is not used
   * here.
   */
  function storedImportanceText(card: CardOut): string {
    const entry = labels.find((label) => label.tier === card.importance_tier);
    const name = entry
      ? `${entry.label} (${entry.value.toFixed(1)})`
      : card.importance_tier.toUpperCase();
    const source =
      card.importance_source === "card"
        ? "this card"
        : card.importance_source === "note"
          ? "note"
          : "profile default";
    return `${name} · ${source}`;
  }

  function exportNote(format: ExportFormat) {
    if (!selectedNote) {
      return;
    }
    services.events.emit("transfer.exportRequested", {
      format,
      scope: {
        kind: "notes",
        note_guids: [selectedNote.guid],
      },
    });
  }

  function openNewDeck(fromPicker: boolean) {
    if (fromPicker) {
      setDeckPickerOpen(false);
      setDeckPickerInitialId(null);
      setNewDeckOrigin("deck-picker");
    } else {
      setNewDeckOrigin(null);
    }
    setNewDeckOpen(true);
  }

  function handleNewDeckCreated(deckId: string, updatedDecks: DeckOut[]) {
    setDecks(updatedDecks);
    setNewDeckOpen(false);
    if (newDeckOrigin === "deck-picker") {
      setNewDeckOrigin(null);
      setDeckPickerInitialId(deckId);
      setDeckPickerOpen(true);
    } else {
      setDeckId(deckId);
    }
  }

  function closeNewDeck() {
    setNewDeckOpen(false);
    if (newDeckOrigin === "deck-picker") {
      setNewDeckOrigin(null);
      setDeckPickerInitialId(null);
      setDeckPickerOpen(true);
    } else {
      setNewDeckOrigin(null);
    }
  }

  /** Close Card properties and remember the row a picker was opened from. */
  function leavePropertiesFor(row: CardPropertiesRow): void {
    setPropertiesReturnRow(row);
    setOpenMenu(null);
  }

  /**
   * Reopen Card properties on the row whose picker just closed. Returns false
   * when the picker was not opened from the menu, so the caller keeps its own
   * focus behavior.
   */
  function restoreProperties(): boolean {
    const row = propertiesReturnRow;
    if (row === null) {
      return false;
    }
    setPropertiesReturnRow(null);
    setOpenMenu("properties");
    setPropertiesFocusRow(row);
    return true;
  }

  function closeTypePicker(): void {
    setTypePickerOpen(false);
    restoreProperties();
  }

  function closePendingTypeChange(): void {
    setPendingTypeChange(null);
    restoreProperties();
  }

  function closeCardsDialog(): void {
    setCardsDialog(false);
    restoreProperties();
  }

  function openDeckPicker() {
    leavePropertiesFor("deck");
    setDeckPickerInitialId(null);
    setDeckPickerOpen(true);
  }

  function closeDeckPicker() {
    setDeckPickerOpen(false);
    setDeckPickerInitialId(null);
    if (!restoreProperties()) {
      propertiesTriggerRef.current?.focus();
    }
  }

  function closeCardTypeDialog() {
    setCardTypeOpen(false);
    if (!restoreProperties()) {
      propertiesTriggerRef.current?.focus();
    }
  }

  function confirmDeck(deckId: string) {
    setDeckId(deckId);
    setDeckPickerOpen(false);
    setDeckPickerInitialId(null);
    if (!restoreProperties()) {
      saveButtonRef.current?.focus();
    }
  }

  function choosePreviewedCard(index: number) {
    setPreviewIndex(index);
    setPreviewFace("front");
    setPreviewRevealed(false);
    setPreviewSelected([]);
  }

  async function openNotePicker() {
    if (openMenu === "notes") {
      setOpenMenu(null);
      return;
    }
    setOpenMenu("notes");
    setPickerQuery("");
    setPickerBusy(true);
    try {
      const page = await client.listNotes({ limit: 100 });
      setPickerNotes(page.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load notes.");
    } finally {
      setPickerBusy(false);
    }
  }

  function openFieldsDialog() {
    setOpenMenu(null);
    setFieldsOffset({ x: 0, y: 0 });
    setFieldsDialog(true);
  }

  async function handleNoteTypeSaved(updated: NoteTypeOut) {
    setFieldsDialog(false);
    closeCardsDialog();
    await refreshReferenceData();
    setTypeKey(updated.key);
    if (mode === "edit" && selectedNote) {
      setSelectedNote(await client.getNote(selectedNote.note_id));
    }
  }

  function confirmTypeChange(): void {
    const key = pendingTypeChange;
    setPendingTypeChange(null);
    if (key) {
      applyTypeChange(key);
    }
    restoreProperties();
  }

  async function handleFieldsSaved(
    updated: NoteTypeOut,
    changes: FieldSaveChanges,
  ) {
    // The field list changed, so any per-type snapshot may name a field that no
    // longer exists. Start the drafts fresh after the server migration.
    typeDraftsRef.current = {};
    resetFieldHistory();
    setSourceFields({});
    replaceFields((current) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(current)) {
        if (changes.removed.includes(key)) {
          continue;
        }
        next[changes.renamed[key] ?? key] = value;
      }
      for (const field of updated.fields) {
        if (!(field.name in next)) {
          next[field.name] = "";
        }
      }
      return next;
    });
    await handleNoteTypeSaved(updated);
  }

  function openCardsDialog() {
    setOpenMenu(null);
    setCardsOffset({ x: 0, y: 0 });
    setCardsDialog(true);
  }

  function beginCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    // Keep the header buttons (help, close) clickable.
    if ((event.target as Element).closest("button")) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    cardsDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: cardsOffset.x,
      originY: cardsOffset.y,
    };
  }

  function moveCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = cardsDragRef.current;
    if (!drag) {
      return;
    }
    setCardsOffset({
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    });
  }

  function endCardsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!cardsDragRef.current) {
      return;
    }
    cardsDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function beginFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if ((event.target as Element).closest("button")) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    fieldsDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: fieldsOffset.x,
      originY: fieldsOffset.y,
    };
  }

  function moveFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = fieldsDragRef.current;
    if (!drag) {
      return;
    }
    setFieldsOffset({
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    });
  }

  function endFieldsDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!fieldsDragRef.current) {
      return;
    }
    fieldsDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  /** Opens the Fields editor in its own same-origin window. */
  function detachFieldsWindow() {
    if (!selectedType) {
      return;
    }
    const existing = fieldsPopupRef.current;
    if (existing && !existing.window.closed) {
      existing.window.focus();
      return;
    }
    const popup = window.open("", "fsrs-note-fields", "width=900,height=640");
    if (!popup) {
      events.emit("status.hint", {
        text: "The browser blocked the detached window. Allow popups for this app.",
      });
      return;
    }
    const doc = popup.document;
    doc.title = `Fields for ${selectedType.name}`;
    const unregisterTheme = registerThemeRoot(doc.documentElement);
    const unregisterFont = registerCardFontRoot(doc.documentElement);
    const uninstallFontShortcuts = installCardFontScaleShortcuts(popup);
    doc.documentElement.classList.add("popout-window");
    for (const node of Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )) {
      doc.head.appendChild(node.cloneNode(true));
    }
    doc.body.style.margin = "0";
    const mount = doc.createElement("div");
    doc.body.appendChild(mount);
    const root = createRoot(mount);
    const close = () => popup.close();
    const noteType = selectedType;
    root.render(
      <PanelServicesProvider services={services}>
        <div className={styles.detachedShell}>
          <header className={styles.detachedHeader}>
            <h2>Fields for {noteType.name}</h2>
            <div className={styles.detachedActions}>
              <HelpButton
                topic="note-types"
                hint="Fields are the note's content slots; saving a built-in type copies it into your profile first."
                subject="note-type fields"
              />
              <button
                className={styles.dialogClose}
                type="button"
                aria-label="Close detached fields window"
                onClick={close}
              >
                ×
              </button>
            </div>
          </header>
          <div className={styles.detachedBody}>
            <FieldsEditor
              noteType={noteType}
              onSaved={handleFieldsSaved}
              onClose={close}
            />
          </div>
        </div>
      </PanelServicesProvider>,
    );
    fieldsPopupRef.current = { window: popup, root };
    popup.addEventListener("beforeunload", () => {
      unregisterTheme();
      unregisterFont();
      uninstallFontShortcuts();
      fieldsPopupRef.current = null;
      try {
        root.unmount();
      } catch {
        // The popup document is already gone.
      }
    });
  }

  /** Opens the Cards editor in its own same-origin window (ADR 0040 follow-up). */
  function detachCardsWindow() {
    if (!selectedType) {
      return;
    }
    const existing = cardsPopupRef.current;
    if (existing && !existing.window.closed) {
      existing.window.focus();
      return;
    }
    const popup = window.open("", "fsrs-card-types", "width=1000,height=720");
    if (!popup) {
      events.emit("status.hint", {
        text: "The browser blocked the detached window. Allow popups for this app.",
      });
      return;
    }
    const doc = popup.document;
    doc.title = `Card types for ${selectedType.name}`;
    const unregisterTheme = registerThemeRoot(doc.documentElement);
    const unregisterFont = registerCardFontRoot(doc.documentElement);
    const uninstallFontShortcuts = installCardFontScaleShortcuts(popup);
    doc.documentElement.classList.add("popout-window");
    for (const node of Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )) {
      doc.head.appendChild(node.cloneNode(true));
    }
    doc.body.style.margin = "0";
    const mount = doc.createElement("div");
    doc.body.appendChild(mount);
    const root = createRoot(mount);
    const close = () => popup.close();
    const noteType = selectedType;
    root.render(
      <PanelServicesProvider services={services}>
        <div className={styles.detachedShell}>
          <header className={styles.detachedHeader}>
            <h2>Card types for {noteType.name}</h2>
            <div className={styles.detachedActions}>
              <HelpButton
                topic="card-types"
                hint="Each template creates one card type; saving updates every note of this type."
                subject="card types"
              />
              <button
                className={styles.dialogClose}
                type="button"
                aria-label="Close detached card types window"
                onClick={close}
              >
                ×
              </button>
            </div>
          </header>
          <div className={styles.detachedBody}>
            <TemplatesEditor
              noteType={noteType}
              sampleFields={fields}
              onSaved={handleNoteTypeSaved}
              onClose={close}
            />
          </div>
        </div>
      </PanelServicesProvider>,
    );
    cardsPopupRef.current = { window: popup, root };
    popup.addEventListener("beforeunload", () => {
      unregisterTheme();
      unregisterFont();
      uninstallFontShortcuts();
      cardsPopupRef.current = null;
      try {
        root.unmount();
      } catch {
        // The popup document is already gone.
      }
    });
    setCardsDialog(false);
  }

  function clearField(name: string) {
    const number = choiceNumber(name);
    const letter =
      choiceSpec && number !== null ? choiceLetterForNumber(number) : null;
    commitFields(
      (current) => {
        const next = { ...current, [name]: "" };
        // Clearing a choice also unmarks it as correct.
        if (choiceSpec && letter) {
          next[choiceSpec.correctField] = choiceLetters(
            next[choiceSpec.correctField] ?? "",
          )
            .filter((entry) => entry !== letter)
            .join(",");
        }
        return next;
      },
      { boundary: true },
    );
    requestFieldFocus(name, 0);
  }

  function toggleField(name: string) {
    setCollapsedFields((current) => ({
      ...current,
      [name]: !current[name],
    }));
  }

  function captureFieldSelection(field: string): FieldSelection {
    const value = fieldsRef.current[field] ?? "";
    return {
      field,
      ...captureTextInsertion(fieldHandles.current[field] ?? null, value),
    };
  }

  function insertAtCapturedSelection(target: FieldSelection, text: string) {
    // A double-click often includes the following space; keep it in the field.
    const bounds = trimSelectionWhitespace(
      target.snapshot,
      target.start,
      target.end,
    );
    const insertionTarget = { ...target, ...bounds };
    let caret = 0;
    commitFields(
      (current) => {
        const result = applyTextInsertion(
          current[target.field] ?? "",
          insertionTarget,
          text,
        );
        caret = result.caret;
        return { ...current, [target.field]: result.value };
      },
      { boundary: true },
    );
    requestFieldFocus(target.field, caret);
  }

  function insertIntoFocused(text: string) {
    const name = focusedField;
    if (!name) {
      return;
    }
    insertAtCapturedSelection(captureFieldSelection(name), text);
  }

  /** Wrap the selection (or insert a placeholder) in Markdown/HTML markers. */
  function wrapSelection(prefix: string, suffix: string, placeholder: string) {
    const name = focusedField;
    if (!name) {
      return;
    }
    const handle = fieldHandles.current[name];
    const value = fieldsRef.current[name] ?? "";
    const rawStart = handle?.selectionStart ?? value.length;
    const rawEnd = handle?.selectionEnd ?? value.length;
    const { start, end } = trimSelectionWhitespace(value, rawStart, rawEnd);
    const selected = value.slice(start, end);
    const inner = selected || placeholder;
    const next = `${value.slice(0, start)}${prefix}${inner}${suffix}${value.slice(end)}`;
    commitFields(
      (current) => ({ ...current, [name]: next }),
      { boundary: true },
    );
    const innerStart = start + prefix.length;
    if (selected) {
      const caret = innerStart + inner.length;
      requestFieldFocus(name, caret, caret);
    } else {
      requestFieldFocus(name, innerStart, innerStart + inner.length);
    }
  }

  function toggleIoMaskEditor() {
    setIoMaskEditorVisible((visible) => !visible);
    setFocusedField(null);
  }

  function resetImageOcclusion() {
    if (!ioSpec || busy || !ioImageMediaId) {
      return;
    }
    const win = ownerWindowOf(bodyRef.current);
    if (
      !win.confirm("Are you sure you want to reset this image occlusion?")
    ) {
      return;
    }
    commitFields(
      (current) => {
        const next = {
          ...current,
          [ioSpec.occlusionField]: serializeOcclusion(
            emptyOcclusionDocument(),
          ),
        };
        if (mode === "new") {
          next[ioSpec.imageField] = "";
        }
        return next;
      },
      { boundary: true },
    );
    setIoResetGeneration((value) => value + 1);
    setIoMaskEditorVisible(true);
    setFocusedField(null);
  }

  /** Wrap the selected lines in a block wrapper, with Markdown blank lines. */
  function wrapLines(open: string, close: string) {
    applyLineTransform((lines) => ["", open, "", ...lines, "", close, ""]);
  }

  function insertLink() {
    const answer = window.prompt(
      "Link URL (https://, http://, or mailto:)",
      "https://",
    );
    if (answer === null) {
      return;
    }
    const url = normalizeExternalUrl(answer, "link");
    if (!url) {
      events.emit("status.hint", {
        text: "Enter an http://, https://, or mailto: link.",
      });
      return;
    }
    wrapSelection("[", `](${url})`, "text");
  }

  function insertImageUrl() {
    const answer = window.prompt("Image URL (https://)", "https://");
    if (answer === null) {
      return;
    }
    const url = normalizeExternalUrl(answer, "image");
    if (!url) {
      events.emit("status.hint", { text: "Enter an https:// image URL." });
      return;
    }
    wrapSelection("![", `](${url})`, "alt");
  }

  function openMediaLinkPicker() {
    const name = focusedField;
    if (!name) {
      return;
    }
    const handle = fieldHandles.current[name];
    const value = fieldsRef.current[name] ?? "";
    const rawStart = handle?.selectionStart ?? value.length;
    const rawEnd = handle?.selectionEnd ?? value.length;
    const { start, end } = trimSelectionWhitespace(value, rawStart, rawEnd);
    const selected = value.slice(start, end);
    if (!selected) {
      events.emit("status.hint", {
        text: "Select the text to link, then choose an image.",
      });
      handle?.focus();
      return;
    }
    setMediaLinkTarget({
      target: { field: name, start, end, snapshot: value },
      text: selected,
    });
  }

  function closeMediaLinkPicker() {
    const pending = mediaLinkTarget;
    setMediaLinkTarget(null);
    if (pending === null) {
      return;
    }
    requestFieldFocus(
      pending.target.field,
      pending.target.start,
      pending.target.end,
    );
  }

  function linkMedia(item: { media_id: string }) {
    const pending = mediaLinkTarget;
    if (pending === null) {
      return;
    }
    setMediaLinkTarget(null);
    insertAtCapturedSelection(
      pending.target,
      mediaLinkMarkdown(pending.text, item.media_id),
    );
  }

  function openMediaMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    if (!focusedField) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setMediaMenu({
      x: rect.left,
      y: rect.bottom + 4,
      target: captureFieldSelection(focusedField),
    });
  }

  function chooseMediaFromLibrary() {
    const pending = mediaMenu;
    setMediaMenu(null);
    if (pending !== null) {
      setMediaInsertTarget(pending.target);
    }
  }

  function chooseMediaUpload() {
    const pending = mediaMenu;
    setMediaMenu(null);
    if (pending === null) {
      return;
    }
    mediaTargetRef.current = pending.target;
    mediaInputRef.current?.click();
  }

  function closeMediaInsertPicker() {
    const pending = mediaInsertTarget;
    setMediaInsertTarget(null);
    if (pending !== null) {
      requestFieldFocus(pending.field, pending.start, pending.end);
    }
  }

  function insertPickedMedia(item: MediaListItemOut) {
    const pending = mediaInsertTarget;
    if (pending === null) {
      return;
    }
    setMediaInsertTarget(null);
    insertAtCapturedSelection(
      pending,
      mediaMarkdown(mediaAltFromName(item.original_name), item.media_id),
    );
  }

  function handleMediaFilesPicked(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    const target = mediaTargetRef.current;
    mediaTargetRef.current = null;
    if (target === null || files.length === 0) {
      return;
    }
    const { accepted, rejected } = pickMediaFiles(files);
    const hint = mediaRejectionHint(rejected);
    if (hint !== null) {
      events.emit("status.hint", { text: hint });
    }
    if (accepted.length > 0) {
      void uploadMediaFiles(target, accepted);
    }
  }

  function insertMediaFromFiles(
    field: string,
    target: { start: number; end: number; snapshot: string },
    files: readonly File[],
  ): boolean {
    if (files.length === 0) {
      return false;
    }
    const insertionTarget: FieldSelection = { field, ...target };
    const { accepted, rejected } = pickMediaFiles(files);
    const hint = mediaRejectionHint(rejected);
    if (hint !== null) {
      events.emit("status.hint", { text: hint });
    }
    if (accepted.length > 0) {
      void uploadMediaFiles(insertionTarget, accepted);
    }
    return true;
  }

  async function uploadMediaFiles(
    target: FieldSelection,
    files: readonly File[],
  ) {
    if (media === null) {
      events.emit("status.hint", { text: "Media uploads are unavailable." });
      return;
    }
    setUploadingMedia((count) => count + files.length);
    try {
      type Uploaded = { alt: string; mediaId: string };
      const results: PromiseSettledResult<Uploaded>[] = new Array(files.length);
      let next = 0;
      // Two in flight at most: a 250 MB video and its browser blob are heavy.
      const worker = async () => {
        while (next < files.length) {
          const index = next;
          next += 1;
          const file = files[index];
          if (file === undefined) {
            return;
          }
          try {
            const uploaded = await client.uploadMedia(file);
            media.putLocal(uploaded.media_id, file, uploaded.mime_type);
            results[index] = {
              status: "fulfilled",
              value: {
                alt: mediaAltFromName(file.name),
                mediaId: uploaded.media_id,
              },
            };
          } catch (error) {
            results[index] = { status: "rejected", reason: error };
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(2, files.length) }, worker),
      );
      const successes: { alt: string; mediaId: string }[] = [];
      let failures = 0;
      let firstFailure: unknown = null;
      for (const result of results) {
        if (result.status === "fulfilled") {
          successes.push(result.value);
        } else {
          failures += 1;
          if (firstFailure === null) {
            firstFailure = result.reason;
          }
        }
      }
      if (successes.length > 0) {
        insertAtCapturedSelection(target, joinMediaMarkdown(successes));
        events.emit("media.changed", {
          mediaIds: successes.map((entry) => entry.mediaId),
          deleted: false,
        });
      }
      if (failures > 0) {
        events.emit("status.hint", {
          text:
            failures === 1 && firstFailure instanceof Error
              ? firstFailure.message
              : failures === 1
                ? "One media upload failed."
                : `${failures} media uploads failed.`,
        });
      }
    } finally {
      setUploadingMedia((count) => Math.max(0, count - files.length));
    }
  }

  function applyLineTransform(transform: (lines: string[]) => string[]) {
    const name = focusedField;
    if (!name) {
      return;
    }
    const handle = fieldHandles.current[name];
    const value = fieldsRef.current[name] ?? "";
    const start = handle?.selectionStart ?? value.length;
    const end = handle?.selectionEnd ?? value.length;
    const blockStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const blockEnd = value.indexOf("\n", end);
    const stop = blockEnd === -1 ? value.length : blockEnd;
    const block = value.slice(blockStart, stop);
    const nextBlock = transform(block.split("\n")).join("\n");
    const next = `${value.slice(0, blockStart)}${nextBlock}${value.slice(stop)}`;
    commitFields(
      (current) => ({ ...current, [name]: next }),
      { boundary: true },
    );
    // A line transform can add or remove prefixes; place the caret after the
    // transformed block, matching the old textarea behavior.
    requestFieldFocus(name, blockStart + nextBlock.length);
  }

  function prefixLines(makePrefix: (index: number) => string) {
    applyLineTransform((lines) =>
      lines.map((line, index) => `${makePrefix(index)}${line}`),
    );
  }

  function indentLines(spaces: number) {
    applyLineTransform((lines) =>
      lines.map((line) =>
        spaces > 0
          ? `${"  ".repeat(spaces)}${line}`
          : line.replace(/^ {0,2}/, ""),
      ),
    );
  }

  function insertTrademark() {
    insertIntoFocused("™");
  }

  function beginWindowDrag(
    onMove: (event: PointerEvent) => void,
    onEnd: () => void,
  ) {
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      dragCleanupRef.current = null;
      onEnd();
    };
    dragCleanupRef.current = end;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  function wrapCloze() {
    // Only the template's cloze field generates cards; a deletion inserted in
    // any other field (for example Back Extra) would never be rendered.
    const name = clozeFieldName;
    if (!name) {
      return;
    }
    const handle = fieldHandles.current[name];
    const value = fieldsRef.current[name] ?? "";
    const rawStart = handle?.selectionStart ?? value.length;
    const rawEnd = handle?.selectionEnd ?? value.length;
    const { start, end } = trimSelectionWhitespace(value, rawStart, rawEnd);
    const selected = value.slice(start, end);
    const inner = selected || "text";
    const marker = `{{c${clozeOrdinal}::${inner}}}`;
    const next = `${value.slice(0, start)}${marker}${value.slice(end)}`;
    commitFields(
      (current) => ({ ...current, [name]: next }),
      { boundary: true },
    );
    const innerStart = start + 5 + String(clozeOrdinal).length;
    if (selected) {
      const caret = innerStart + inner.length;
      requestFieldFocus(name, caret, caret);
    } else {
      requestFieldFocus(name, innerStart, innerStart + inner.length);
    }
  }

  function startPreviewResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const body = bodyRef.current;
    if (!body) {
      return;
    }
    const rect = body.getBoundingClientRect();
    let latest = previewWidth;
    setResizing(true);
    beginWindowDrag(
      (moveEvent) => {
        const percent = stackedPreview
          ? ((rect.bottom - moveEvent.clientY) / rect.height) * 100
          : ((moveEvent.clientX - rect.left) / rect.width) * 100;
        latest = Math.min(70, Math.max(20, percent));
        setPreviewWidth(latest);
      },
      () => {
        persistPreviewWidth(latest);
        setResizing(false);
      },
    );
  }

  function resizeWithKeyboard(delta: number) {
    const next = Math.min(70, Math.max(20, previewWidth + delta));
    setPreviewWidth(next);
    persistPreviewWidth(next);
  }

  function togglePaneMode() {
    if (onPaneModeToggle) {
      onPaneModeToggle();
      return;
    }
    setPaneModeState((current) => {
      const next: PaneMode = current === "split" ? "editor" : "split";
      persistPaneMode(next);
      return next;
    });
  }

  function addSuggestedTag(name: string) {
    setTagsText((current) => appendSuggestedTag(current, name));
    // The clicked chip disappears once it is filtered out; keep typing in Tags.
    tagsInputRef.current?.focus();
  }

  const pickerResults = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    if (!query) {
      return pickerNotes;
    }
    return pickerNotes.filter((note) => {
      const haystack = `${previewText(note)} ${note.note_type} ${note.tags.join(" ")}`;
      return haystack.toLowerCase().includes(query);
    });
  }, [pickerNotes, pickerQuery]);

  const clozeFieldName = useMemo(
    () => clozeFieldNameOf(selectedType),
    [selectedType],
  );

  return (
    <section
      className={embedded ? `${styles.panel} ${styles.embeddedPanel}` : styles.panel}
      data-testid={embedded ? "browser-edit-card" : "notes-panel"}
      aria-label={instance?.title ?? "Card editor"}
    >
      {!ready ? (
        <p className={styles.loading}>Loading notes…</p>
      ) : (
        <>
      {/* The bar spans the whole work area, preview and editor alike, and stays
          put when the swap icon collapses the preview. */}
      <header
        className={
          embedded ? `${styles.topbar} ${styles.topbarInline}` : styles.topbar
        }
      >
        <div className={styles.topFields}>
        <div className={styles.topField}>
          <span>{embedded ? "Note" : "Note type"}</span>
          <div className={styles.controlRow}>
            <button
              className={styles.typeButton}
              type="button"
              aria-label="Note type"
              aria-haspopup="dialog"
              aria-expanded={typePickerOpen}
              disabled={busy}
              title={
                mode === "edit"
                  ? "Change the note type; fields with the same name keep their values."
                  : "Choose the note type"
              }
              onClick={() => setTypePickerOpen(true)}
            >
              <span className={styles.typeButtonValue}>
                {selectedType?.name ?? "Choose…"}
              </span>
              <span className={styles.chipCaret} aria-hidden="true">▾</span>
            </button>
            <button
              className={styles.moreButton}
              type="button"
              aria-label="Field options"
              title="Fields…"
              onClick={openFieldsDialog}
            >
              ⋯
            </button>
          </div>
        </div>
        <div className={styles.topField}>
          <span>{embedded ? "Card" : "Card type"}</span>
          <div className={styles.controlRow}>
            <select
              aria-label="Card type"
              value={Math.min(previewIndex, Math.max(0, cards.length - 1))}
              onChange={(event) =>
                choosePreviewedCard(Number(event.target.value))
              }
              disabled={cards.length === 0}
            >
              {cards.length === 0 ? (
                <option value={0}>No cards yet</option>
              ) : (
                cards.map((card, index) => (
                  <option key={card.key} value={index}>
                    {card.label}
                  </option>
                ))
              )}
            </select>
            <button
              className={styles.moreButton}
              type="button"
              aria-label="Card type options"
              title="Card types…"
              onClick={openCardsDialog}
            >
              ⋯
            </button>
          </div>
        </div>
        <div className={styles.topField}>
          <span>Deck</span>
          <div className={styles.controlRow}>
            <select
              aria-label="Note deck"
              value={deckId}
              onChange={(event) => setDeckId(event.target.value)}
            >
              <option value="">{embedded ? "Choose…" : "Choose a deck…"}</option>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
            <button
              className={styles.newDeckButton}
              type="button"
              aria-label="New deck"
              title="New deck"
              onClick={() => openNewDeck(false)}
            >
              New
            </button>
          </div>
        </div>
        </div>
        {browserControls ? (
          <button
            className={styles.floatIcon}
            type="button"
            aria-label="Open editor in a window"
            title="Open this card in a floating window"
            onClick={browserControls.onFloat}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
              <rect
                x="2"
                y="4"
                width="9"
                height="9"
                rx="1"
                fill="none"
                stroke="currentColor"
              />
              <path
                d="M9.5 2.5h4v4M13.5 2.5 8 8"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}

        <div className={styles.topActions}>
          {browserControls ? (
            <>
              <button
                className={styles.ghost}
                type="button"
                aria-label="Toggle preview pane"
                aria-pressed={paneMode === "editor"}
                title={
                  paneMode === "split" ? "Hide preview pane" : "Show preview pane"
                }
                onClick={togglePaneMode}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                  <rect
                    x="1.5"
                    y="2.5"
                    width="13"
                    height="11"
                    rx="1.5"
                    fill="none"
                    stroke="currentColor"
                  />
                  {paneMode === "editor" ? (
                    <rect
                      x="2.5"
                      y="3.5"
                      width="11"
                      height="9"
                      fill="currentColor"
                      opacity="0.35"
                    />
                  ) : (
                    <line
                      x1="6.5"
                      y1="2.5"
                      x2="6.5"
                      y2="13.5"
                      stroke="currentColor"
                    />
                  )}
                </svg>
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={browserControls.onToggleDock}
              >
                {browserControls.dock === "bottom" ? "Dock right" : "Dock bottom"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                aria-label="Hide card editor"
                onClick={browserControls.onHide}
              >
                Hide
              </button>
              {exportNoteMenu}
              {deleteNoteButton}
            </>
          ) : (
            <>
              {exportNoteMenu}
              {deleteNoteButton}
              {hidePaneToggle ? null : (
                <button
                  className={styles.ghost}
                  type="button"
                  aria-label="Toggle preview pane"
                  title={
                    paneMode === "split"
                      ? "Hide preview pane"
                      : "Show preview pane"
                  }
                  data-pane-mode={paneMode}
                  onClick={togglePaneMode}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <rect
                      x="1.5"
                      y="2.5"
                      width="13"
                      height="11"
                      rx="1.5"
                      fill="none"
                      stroke="currentColor"
                    />
                    {paneMode === "editor" ? (
                      <rect
                        x="2.5"
                        y="3.5"
                        width="11"
                        height="9"
                        fill="currentColor"
                        opacity="0.35"
                      />
                    ) : (
                      <line
                        x1="6.5"
                        y1="2.5"
                        x2="6.5"
                        y2="13.5"
                        stroke="currentColor"
                      />
                    )}
                  </svg>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.hint} data-testid="note-notice">
          {notice}
        </p>
      ) : null}
      {captureNotice ? (
        <p
          className={styles.hint}
          role="status"
          data-testid="capture-notice"
        >
          {captureNoticeMessage(captureNotice)}
          {captureNotice.kind === "auto-switch" ? (
            <button
              className={styles.link}
              type="button"
              onClick={() => {
                applyTypeChange(captureNotice.previousTypeKey);
                setCaptureNotice(null);
              }}
            >
              Undo
            </button>
          ) : null}
          {captureNotice.kind === "manual" ? (
            <button
              className={styles.link}
              type="button"
              onClick={() => {
                const primary =
                  primaryCaptureFieldName(selectedType);
                if (primary) {
                  switchToClozeCapture(
                    fieldsRef.current[primary] ?? "",
                    false,
                  );
                }
              }}
            >
              Switch to Cloze
            </button>
          ) : null}
        </p>
      ) : null}

      <div
        className={stackedPreview ? styles.bodyStacked : styles.body}
        ref={bodyRef}
      >
        {paneMode !== "editor" ? (
          <>
        <aside
          className={styles.previewPane}
          aria-label="Note preview"
          style={paneMode === "split" ? { flexBasis: `${previewWidth}%` } : undefined}
        >
          {activeCard ? (
            <article className={styles.previewCard}>
              <div
                className={styles.previewFaceTabs}
                role="tablist"
                aria-label="Card face"
              >
                {(["front", "back"] as const).map((face) => (
                  <button
                    key={face}
                    id={`${formId}-${face}-face`}
                    className={
                      previewFace === face
                        ? styles.previewFaceTabActive
                        : styles.previewFaceTab
                    }
                    type="button"
                    role="tab"
                    aria-selected={previewFace === face}
                    aria-controls={`${formId}-face-panel`}
                    onClick={() => setPreviewFace(face)}
                  >
                    {face === "front" ? "Front" : "Back"}
                  </button>
                ))}
              </div>
              <div
                id={`${formId}-face-panel`}
                className={`${styles.previewFacePanel} ${styles.previewScope}`}
                role="tabpanel"
                aria-labelledby={`${formId}-${previewFace}-face`}
              >
                <style>{previewCss}</style>
                <div className="card">
                  {previewFace === "front" ? (
                    preview.occlusion ? (
                      <div className={styles.previewReviewQuestion}>
                        <OcclusionCard
                          content={preview.occlusion}
                          revealed={false}
                          controls={false}
                        />
                      </div>
                    ) : preview.front.length ? (
                      <div className={styles.previewReviewQuestion}>
                        <TemplateSegments
                          segments={preview.front}
                          choices={previewFrontChoices}
                          mode="static"
                        />
                      </div>
                    ) : (
                      <span className={styles.placeholder}>Empty front</span>
                    )
                  ) : preview.occlusion ? (
                    <div className={styles.previewReviewQuestion}>
                      {/* Non-interactive by design: the reveal toggle belongs
                          to Review; expose it here if the preview should gain
                          interaction later. */}
                      <OcclusionCard
                        content={preview.occlusion}
                        revealed
                        controls={false}
                      />
                    </div>
                  ) : (
                    <div className={styles.previewReviewAnswer}>
                      {preview.back.length ? (
                        <TemplateSegments
                          segments={preview.back}
                          choices={preview.choices}
                          mode="result"
                          correctAnswers={preview.correctAnswersText}
                        />
                      ) : (
                        <span className={styles.placeholder}>Empty back</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ) : (
            <div className={styles.previewEmpty}>
              <p>No cards yet.</p>
              {isClozeType ? (
                <p>Add a cloze deletion with the Cloze button to generate a card.</p>
              ) : null}
            </div>
          )}
          {tagsText.trim() ? (
            <p className={styles.previewTags}>
              {parseTagList(tagsText)
                .map((tag) => `#${tag}`)
                .join(" ")}
            </p>
          ) : null}
        </aside>
        {paneMode === "split" ? (
          <div
            className={
              stackedPreview
                ? styles.resizeHandleHorizontal
                : styles.resizeHandle
            }
            role="separator"
            aria-label="Resize preview"
            aria-orientation={stackedPreview ? "horizontal" : "vertical"}
            aria-valuenow={Math.round(previewWidth)}
            aria-valuemin={20}
            aria-valuemax={70}
            tabIndex={0}
            data-active={resizing ? "true" : "false"}
            onPointerDown={startPreviewResize}
            onKeyDown={(event) => {
              if (stackedPreview) {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  resizeWithKeyboard(2);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  resizeWithKeyboard(-2);
                }
                return;
              }
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                resizeWithKeyboard(-2);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                resizeWithKeyboard(2);
              }
            }}
          />
        ) : null}
          </>
        ) : null}

        <div className={styles.editor}>
          <div
            className={
              embedded
                ? `${styles.toolsHost} ${styles.toolsCollapse}`
                : styles.toolsHost
            }
          >
          {embedded ? (
            <div className={styles.toolsGrip} aria-hidden="true" />
          ) : null}
          <div className={styles.editorToolbar}>
            <div className={styles.formatRow} role="toolbar" aria-label="Card editing">
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Undo field edit"
                title="Undo (Ctrl+Z)"
                data-testid="field-undo"
                disabled={
                  busy ||
                  (isImageOcclusion && ioMaskEditorVisible) ||
                  !historyState.canUndo
                }
                onClick={() => undoFieldEdit(focusedField)}
              >
                <MdiIcon path={mdiUndo} />
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Redo field edit"
                title="Redo (Ctrl+Shift+Z or Ctrl+Y)"
                data-testid="field-redo"
                disabled={
                  busy ||
                  (isImageOcclusion && ioMaskEditorVisible) ||
                  !historyState.canRedo
                }
                onClick={() => redoFieldEdit(focusedField)}
              >
                <MdiIcon path={mdiRedo} />
              </button>
              <span className={styles.toolDivider} aria-hidden="true" />
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Type settings"
                title="Manage note types"
                onClick={() => setManageTypesOpen(true)}
              >
                ⚙
              </button>
              <span className={styles.toolDivider} aria-hidden="true" />
              <select
                className={styles.fontSelect}
                aria-label="Editing font"
                value={focusedField ? selectedFont : "Segoe UI"}
                disabled
                title="The note type's editing font is set in the Fields… menu and applies to every field."
              >
                {["Segoe UI", "Arial", "Consolas", "Times New Roman", "Georgia"].map(
                  (font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ),
                )}
              </select>
              <input
                className={styles.fontSize}
                aria-label="Editing font size"
                type="number"
                value={focusedField ? selectedFontSize : 13}
                disabled
                title="The note type's editing font size is set in the Fields… menu and applies to every field."
              />
              <span className={styles.toolDivider} aria-hidden="true" />
              {(
                [
                  ["B", "Bold", "**", "**", "bold"],
                  ["I", "Italic", "*", "*", "italic"],
                  ["U", "Underline", "<u>", "</u>", "text"],
                  ["S", "Strikethrough", "~~", "~~", "text"],
                  ["x²", "Superscript", "<sup>", "</sup>", "text"],
                  ["x₂", "Subscript", "<sub>", "</sub>", "text"],
                  ["▮", "Highlight", "<mark>", "</mark>", "text"],
                ] as const
              ).map(([glyph, label, prefix, suffix, placeholder]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={
                    label === "Bold"
                      ? "Bold (**text**)"
                      : label === "Italic"
                        ? "Italic (*text*)"
                        : label === "Underline"
                          ? "Underline (<u>text</u>)"
                          : label === "Strikethrough"
                            ? "Strikethrough (~~text~~)"
                            : label === "Superscript"
                              ? "Superscript (<sup>text</sup>)"
                              : label === "Subscript"
                                ? "Subscript (<sub>text</sub>)"
                                : "Highlight (<mark>text</mark>)"
                  }
                  disabled={!focusedField}
                  onClick={() =>
                    wrapSelection(prefix, suffix, placeholder)
                  }
                >
                  {glyph}
                </button>
              ))}
              <select
                className={styles.fontSelect}
                aria-label="Text colour"
                value=""
                disabled={!focusedField}
                title="Colour the selection"
                onChange={(event) => {
                  const choice = event.target.value;
                  if (choice) {
                    wrapSelection(
                      `<span class="${choice}">`,
                      "</span>",
                      "text",
                    );
                  }
                }}
              >
                <option value="">Colour</option>
                <option value="c-red">Red text</option>
                <option value="c-green">Green text</option>
                <option value="c-blue">Blue text</option>
                <option value="c-amber">Amber text</option>
                <option value="c-muted">Muted text</option>
                <option value="hl-yellow">Yellow highlight</option>
                <option value="hl-green">Green highlight</option>
                <option value="hl-blue">Blue highlight</option>
                <option value="hl-red">Red highlight</option>
              </select>
              {isImageOcclusion ? (
                <div className={styles.ioToolbarActions}>
                  <button
                    type="button"
                    className={[
                      styles.iconButton,
                      styles.ioButtonStart,
                      ioMaskEditorVisible ? styles.ioButtonActive : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label="Toggle mask editor"
                    aria-pressed={ioMaskEditorVisible}
                    title="Toggle Mask Editor (Ctrl+Alt+Shift+M)"
                    onClick={toggleIoMaskEditor}
                  >
                    <MdiIcon path={mdiViewDashboard} />
                  </button>
                  <button
                    type="button"
                    className={[styles.iconButton, styles.ioButtonEnd]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label="Reset image occlusion"
                    title="Reset Image Occlusion"
                    disabled={busy || !ioImageMediaId}
                    onClick={resetImageOcclusion}
                  >
                    <MdiIcon path={mdiTableRefresh} />
                  </button>
                </div>
              ) : null}
            </div>
            <div className={styles.formatRow} role="toolbar" aria-label="Paragraph and insert">
              {(
                [
                  ["⇤", "Align left", "align-left"],
                  ["↔", "Align center", "align-center"],
                  ["⇥", "Align right", "align-right"],
                  ["≡", "Justify", "align-justify"],
                ] as const
              ).map(([glyph, label, alignment]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={`${label} (<div class="${alignment}">…</div>)`}
                  disabled={!focusedField}
                  onClick={() =>
                    wrapLines(`<div class="${alignment}">`, "</div>")
                  }
                >
                  {glyph}
                </button>
              ))}
              <span className={styles.toolDivider} aria-hidden="true" />
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Insert media"
                aria-haspopup="menu"
                aria-expanded={mediaMenu !== null}
                title="Insert media from the library or upload a file"
                disabled={!focusedField || uploadingMedia > 0}
                onClick={openMediaMenu}
              >
                <MdiIcon path={mdiImagePlus} />
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Image from URL"
                title="Insert image from URL (![alt](https://…))"
                disabled={!focusedField || uploadingMedia > 0}
                onClick={insertImageUrl}
              >
                URL
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Open media library"
                title="Open the media library"
                onClick={() => events.emit("pane.openRequested", { type: "media" })}
              >
                🗂
              </button>
              <input
                ref={mediaInputRef}
                type="file"
                accept={MEDIA_ACCEPT}
                multiple
                className={styles.mediaFileInput}
                data-testid="editor-media-input"
                tabIndex={-1}
                onChange={handleMediaFilesPicked}
              />
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Insert link"
                title="Insert link ([text](https://…))"
                disabled={!focusedField}
                onClick={insertLink}
              >
                ↗
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Link selection to media"
                title="Link the selected text to an image in the media library ([text](media:…))"
                disabled={!focusedField}
                onClick={openMediaLinkPicker}
              >
                🖼↗
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Horizontal rule"
                title="Insert a horizontal rule"
                disabled={!focusedField}
                onClick={() => insertIntoFocused("\n\n---\n\n")}
              >
                —
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Bulleted list"
                title="Prefix the selected lines with Markdown bullets"
                disabled={!focusedField}
                onClick={() => prefixLines(() => "- ")}
              >
                •≡
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Numbered list"
                title="Prefix the selected lines with numbers"
                disabled={!focusedField}
                onClick={() => prefixLines((index) => `${index + 1}. `)}
              >
                1≡
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Indent"
                title="Indent the selected lines"
                disabled={!focusedField}
                onClick={() => indentLines(1)}
              >
                →
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Outdent"
                title="Outdent the selected lines"
                disabled={!focusedField}
                onClick={() => indentLines(-1)}
              >
                ←
              </button>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Trademark"
                title="Insert ™"
                disabled={!focusedField}
                onClick={insertTrademark}
              >
                ™
              </button>
              {(
                [
                  ["<abbr>", "Insert abbreviation"],
                  ["{}", "Insert math"],
                ] as const
              ).map(([glyph, label]) => (
                <button
                  key={label}
                  className={styles.iconButton}
                  type="button"
                  aria-label={label}
                  title={`${label}: not available yet.`}
                  disabled
                >
                  {glyph}
                </button>
              ))}
              {isClozeType ? (
                <>
                  <span className={styles.toolDivider} aria-hidden="true" />
                  <button
                    className={styles.toolButton}
                    type="button"
                    onClick={wrapCloze}
                    disabled={
                      !clozeFieldName ||
                      (focusedField !== null && focusedField !== clozeFieldName)
                    }
                    title="Wrap the selection in {{cN::…}}"
                  >
                    Cloze
                  </button>
                  <select
                    className={styles.ordinal}
                    aria-label="Cloze number"
                    value={clozeOrdinal}
                    onChange={(event) => setClozeOrdinal(Number(event.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((ordinal) => (
                      <option key={ordinal} value={ordinal}>
                        c{ordinal}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
            </div>
            <div className={styles.formatRow}>
              <span className={styles.toolHint}>
                {uploadingMedia > 0
                  ? `Uploading ${uploadingMedia} file${uploadingMedia === 1 ? "" : "s"}…`
                  : focusedField
                    ? `${focusedField} · ${(fields[focusedField] ?? "").length} chars`
                    : "Markdown + safe HTML · media: library, upload, paste, drop, or https URL"}
              </span>
              <HelpButton
                topic="capture-shortcuts"
                hint="Type ==answer|hint== for a cloze, or question::answer to fill the first two fields."
                subject="capture shortcuts"
              />
            </div>
          </div>
          </div>

          <form
            id={formId}
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {isImageOcclusion ? (
              <ImageOcclusionEditor
                key={`${selectedNote?.note_id ?? "new"}:${ioResetGeneration}`}
                noteType={selectedType}
                fields={fields}
                visible={ioMaskEditorVisible}
                onChange={(name, value) => {
                  // Canvas edits use the mask editor's own undo; clear the
                  // text history so an older text undo cannot revert masks.
                  resetFieldHistory();
                  replaceFields((current) => ({ ...current, [name]: value }));
                }}
                disabled={busy}
              />
            ) : null}
            {!(isImageOcclusion && ioMaskEditorVisible) ? (
            visibleFields.map((field) => {
                // Choice slots render exactly like any other field; the only
                // extra control is the correct-answer radio in the header.
                const number = choiceNumber(field.name);
                const isChoice = choiceSpec !== null && number !== null;
                const letter =
                  isChoice && number !== null
                    ? choiceLetterForNumber(number)
                    : null;
                const multi = Boolean(selectedType?.allows_multiple_correct);
                const marked =
                  letter !== null && correctLettersOfCurrent().includes(letter);
                const choiceEmpty =
                  isChoice && !(fields[field.name] ?? "").trim();
                const noteRole = noteFieldRole(field.name);
                return (
              <div
                className={[
                  styles.fieldBlock,
                  noteRole === "user" ? styles.noteFieldUser : "",
                  noteRole === "ai" ? styles.noteFieldAi : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                data-note-role={noteRole ?? undefined}
                key={field.name}
              >
                <div className={styles.fieldHeader}>
                  <button
                    ref={(node) => {
                      fieldToggleRefs.current[field.name] = node;
                    }}
                    className={styles.fieldToggle}
                    type="button"
                    aria-expanded={!collapsedFields[field.name]}
                    aria-label={`Toggle ${field.name} field`}
                    onClick={() => toggleField(field.name)}
                  >
                    <span className={styles.fieldChevron} aria-hidden="true">
                      {collapsedFields[field.name] ? "▸" : "▾"}
                    </span>
                    <span className={styles.fieldName}>
                      {field.name}
                      {field.required ? (
                        <span className={styles.required}> *</span>
                      ) : null}
                    </span>
                  </button>
                  <div className={styles.fieldHeaderActions}>
                    <input
                      className={styles.fieldCorrectRadio}
                      type="radio"
                      tabIndex={-1}
                      aria-label={
                        isChoice
                          ? `Mark choice ${String.fromCharCode(64 + (number ?? 0))} correct`
                          : `Mark ${field.name} correct`
                      }
                      title={
                        isChoice
                          ? "Mark this choice as correct"
                          : "Only Multiple Choice choice fields can be marked correct."
                      }
                      name={
                        isChoice
                          ? multi
                            ? `mc-correct-${formId}-${number ?? 0}`
                            : `mc-correct-${formId}`
                          : undefined
                      }
                      checked={marked}
                      disabled={!isChoice || choiceEmpty}
                      onChange={() => {
                        if (isChoice && letter) {
                          selectCorrectLetter(letter);
                        }
                      }}
                      onClick={(event) => {
                        if (multi && isChoice && letter) {
                          event.preventDefault();
                          selectCorrectLetter(letter);
                        }
                      }}
                    />
                    <span className={styles.fieldCount}>
                      {(fields[field.name] ?? "").length}
                    </span>
                    <button
                      className={styles.fieldClearButton}
                      type="button"
                      tabIndex={-1}
                      aria-label={`Clear ${field.name} field`}
                      title="Clear this field"
                      onClick={() => clearField(field.name)}
                    >
                      ×
                    </button>
                    <button
                      className={styles.fieldSourceButton}
                      type="button"
                      tabIndex={-1}
                      aria-label={`${field.name} Markdown source`}
                      aria-pressed={Boolean(sourceFields[field.name])}
                      title={
                        sourceFields[field.name]
                          ? "Show rendered links"
                          : "Show Markdown source"
                      }
                      onClick={() =>
                        setSourceFields((current) => ({
                          ...current,
                          [field.name]: !current[field.name],
                        }))
                      }
                    >
                      &lt;&gt;
                    </button>
                  </div>
                </div>
                {!collapsedFields[field.name] ? (
                  <MarkdownFieldEditor
                    key={field.name}
                    ref={(handle) => {
                      fieldHandles.current[field.name] = handle;
                    }}
                    fieldName={field.name}
                    value={fields[field.name] ?? ""}
                    previewLinks={!sourceFields[field.name]}
                    rtl={Boolean(field.rtl)}
                    fontName={field.font_name}
                    fontSize={field.font_size}
                    placeholderText={
                      field.name === clozeFieldName && isClozeType
                        ? "Cloze text with {{c1::deletions}}"
                        : undefined
                    }
                    focusRequest={
                      focusRequest?.field === field.name
                        ? focusRequest
                        : null
                    }
                    onFocus={() => {
                      visitedFieldsRef.current[field.name] = true;
                      if (lastFocusedFieldRef.current !== field.name) {
                        fieldHistory.breakRun();
                        lastFocusedFieldRef.current = field.name;
                      }
                      setFocusedField(field.name);
                    }}
                    onPasteHtml={(target, html) =>
                      handleFieldPasteHtml(field.name, target, html)
                    }
                    onPasteText={(target, text) =>
                      handleFieldPaste(field.name, target, text)
                    }
                    onPasteFiles={(target, files) =>
                      insertMediaFromFiles(field.name, target, files)
                    }
                    onDropFiles={(target, files) =>
                      insertMediaFromFiles(field.name, target, files)
                    }
                    onOpenMediaLink={(mediaId, label) =>
                      setMediaLinkViewer({ mediaId, label })
                    }
                    onOpenExternalLink={(url) =>
                      void createPlatformAdapter().openExternal(url)
                    }
                    onChange={(value, cursor) => {
                      if (
                        handleFieldCapture(
                          field.name,
                          value,
                          cursor ?? null,
                          "change",
                        )
                      ) {
                        return;
                      }
                      commitFields((current) => {
                        const next = { ...current, [field.name]: value };
                        // Clearing a choice also unmarks it as correct.
                        if (choiceSpec && letter && !value.trim()) {
                          const remaining = choiceLetters(
                            next[choiceSpec.correctField] ?? "",
                          ).filter((entry) => entry !== letter);
                          next[choiceSpec.correctField] = remaining.join(",");
                        }
                        return next;
                      });
                    }}
                  />
                ) : null}
              </div>
                );
              })
            ) : null}
            {choiceSpec ? (
              <p className={styles.hint}>
                choice_1 and choice_2 are required; choice_3–choice_12 are
                optional. Mark the correct answer with the radio button beside
                the field name.
              </p>
            ) : null}
            {supportsOptions ? (
              <fieldset className={styles.options}>
                <legend>Options</legend>
                {options.map((option, index) => (
                  <div className={styles.optionRow} key={option.option_id ?? `new-${index}`}>
                    <input
                      aria-label={`Option ${index + 1}`}
                      value={option.text}
                      onChange={(event) => updateOption(index, { text: event.target.value })}
                    />
                    <label className={styles.checkbox}>
                      <input
                        type="checkbox"
                        checked={option.is_correct}
                        onChange={(event) =>
                          updateOption(index, { is_correct: event.target.checked })
                        }
                      />
                      Correct
                    </label>
                    <button
                      className={styles.link}
                      type="button"
                      disabled={options.length <= 2}
                      onClick={() =>
                        setOptions((current) =>
                          current.filter((_item, position) => position !== index),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  className={styles.ghost}
                  type="button"
                  disabled={options.length >= 8}
                  onClick={() =>
                    setOptions((current) => [
                      ...current,
                      { text: "", is_correct: false },
                    ])
                  }
                >
                  Add option
                </button>
                <p className={styles.hint}>Normal authoring uses 2–5 options; the hard cap is 8.</p>
              </fieldset>
            ) : null}


          </form>

            <div className={styles.tagsBar}>
              <div className={styles.tagsRow}>
                <span className={styles.tagsLabel}>Tags</span>
                <input
                  ref={tagsInputRef}
                  className={styles.tagsInput}
                  aria-label="Tags"
                  value={tagsText}
                  placeholder="comma separated; quote tags containing commas"
                  onChange={(event) => setTagsText(event.target.value)}
                />
                <button
                  ref={previewTriggerRef}
                  className={styles.ghost}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setPreviewRevealed(false);
                    setPreviewSelected([]);
                    setPreviewOpen(true);
                  }}
                >
                  Preview
                </button>
              </div>

              {visibleTagSuggestions.length > 0 ? (
                <div
                  className={styles.tagSuggestions}
                  data-testid="note-tag-suggestions"
                  role="group"
                  aria-label="Suggested tag chips"
                >
                  <span
                    className={styles.tagSuggestionsLabel}
                    aria-hidden="true"
                  >
                    Suggested
                  </span>
                  <span className={styles.tagChips}>
                    {visibleTagSuggestions.map((tag) => (
                      <button
                        key={tag.name}
                        className={styles.tagSuggestionChip}
                        type="button"
                        data-testid="note-tag-suggestion"
                        aria-label={`Add tag ${tag.name} to note`}
                        onClick={() => addSuggestedTag(tag.name)}
                      >
                        {tag.name}
                        <span aria-hidden="true">+</span>
                      </button>
                    ))}
                  </span>
                </div>
              ) : null}
              <span className={styles.srOnly} role="status" aria-live="polite">
                {tagSuggestions.tags.length > 0
                  ? `${tagSuggestions.tags.length} suggested tags available`
                  : ""}
              </span>
            </div>

          <div className={styles.actions}>
              <span
                className={styles.actionStatus}
                data-testid="note-action-status"
                aria-live="polite"
              >
                Retention:{" "}
                {retentionMixed
                  ? "Mixed"
                  : retention === null
                    ? "Inherit"
                    : `${Math.round(retention * 100)}%`}
                {" · "}Importance: {importanceLabel}
              </span>
              {choiceError ? (
                <span className={styles.choiceError} role="alert">
                  {choiceError}
                </span>
              ) : null}
              <span className={styles.footerTrio}>
              <FlagButton
                ref={flagButtonRef}
                value={activeFlag}
                open={flagOpen}
                onOpenChange={(open) => {
                  if (open) {
                    setOpenMenu(null);
                  }
                  setFlagOpen(open);
                }}
                triggerRef={flagTriggerRef}
                onChange={(value) => void setActiveCardFlag(value)}
                disabled={!activeSavedCardId}
                busy={busy || flagBusy}
                disabledReason={
                  !activeSavedCardId
                    ? selectedNote
                      ? "Save the note before flagging this card."
                      : "Save the note before flagging its cards."
                    : undefined
                }
                placement="above"
              />
              <CardPropertiesMenu
                open={openMenu === "properties"}
                triggerRef={propertiesTriggerRef}
                busy={busy}
                retention={retention}
                retentionMixed={retentionMixed}
                retentionOptions={retentionOptions}
                importance={importance}
                importanceLabels={labels}
                noteImportance={noteImportance}
                overridingCards={overridingCards}
                totalCards={totalCards}
                noteTypeName={selectedType?.name ?? "Choose…"}
                deckLabel={deckLabel}
                cardTypeLabel={cardTypeLabel}
                focusRow={propertiesFocusRow}
                onFocusRowDone={() => setPropertiesFocusRow(null)}
                initialFocus={propertiesInitialFocus}
                onInitialFocusDone={() => setPropertiesInitialFocus(null)}
                onToggle={() => {
                  if (openMenu === "properties") {
                    setOpenMenu(null);
                  } else {
                    setFlagOpen(false);
                    setOpenMenu("properties");
                  }
                }}
                onClose={() => {
                  setOpenMenu(null);
                  propertiesTriggerRef.current?.focus();
                }}
                onRetention={(value) => {
                  setRetention(value);
                  setRetentionMixed(false);
                  setRetentionTouched(true);
                }}
                onImportance={(value) => setImportance(value)}
                onOpenNoteType={() => {
                  leavePropertiesFor("note-type");
                  setTypePickerOpen(true);
                }}
                onOpenDeck={openDeckPicker}
                onOpenCardType={() => {
                  leavePropertiesFor("card-type");
                  setCardTypeOpen(true);
                }}
              />
              <CardActionsMenu
                open={openMenu === "actions"}
                onOpenChange={(open) => {
                  if (open) {
                    setFlagOpen(false);
                    setOpenMenu("actions");
                  } else {
                    setOpenMenu(null);
                  }
                }}
                triggerRef={actionsTriggerRef}
                portal
                triggerClassName={styles.footerIcon}
                triggerDisabled={!activeSavedCardId}
                triggerTitle={
                  !activeSavedCardId
                    ? selectedNote
                      ? "Save the note before acting on this card."
                      : "Save the note before acting on its cards."
                    : "Card actions (M)"
                }
                cardState={activeSavedCard?.state ?? 0}
                buried={activeBuried}
                suspended={activeSuspended}
                noteSuspended={activeSuspended}
                marked={selectedNote?.tags.includes("marked") ?? false}
                busy={busy || cardActionBusy}
                undoLabel={null}
                onUndo={() => {}}
                onBuryCard={() => void setActiveCardBuried(!activeBuried)}
                onSkipCard={() => {}}
                skipDisabled
                skipDisabledReason="Skip applies to a live review card."
                onResetCard={() => void resetActiveCard()}
                onDeleteCard={() => void deleteActiveCard()}
                onOpenReschedule={() => void openRescheduleFor(activeSavedCardId)}
                onToggleSuspend={() =>
                  void setActiveCardSuspended(!activeSuspended)
                }
                onReviewHistory={() => {
                  if (!activeSavedCardId) {
                    return;
                  }
                  events.emit("reviewHistory.openRequested", {
                    cardId: activeSavedCardId,
                    cardLabel: selectedNote ? previewText(selectedNote) : null,
                    source: "note-editor",
                  });
                }}
                onEdit={focusEditorField}
                onToggleMarked={() => void toggleMarkedNote()}
                onBuryNote={() => void buryActiveNote()}
                onToggleNoteSuspended={() => void toggleSuspendNote()}
                onCreateCopy={() => void createNoteCopy()}
                onExplain={() => openAssistantForCard(EXPLAIN_CARD_PROMPT)}
                onRewrite={() => openAssistantForCard(REWRITE_CARD_PROMPT)}
                cardId={activeSavedCardId}
                noteGuid={selectedNote?.guid ?? null}
                onCopyCardId={() => {
                  if (activeSavedCardId) {
                    void copyIdentifier(activeSavedCardId, "Card ID");
                  }
                }}
                onCopyNoteGuid={() => {
                  if (selectedNote) {
                    void copyIdentifier(selectedNote.guid, "Note GUID");
                  }
                }}
                onDeckOptions={selectedNote ? openDeckOptionsFromMenu : null}
                onDeleteNote={() => void deleteNoteConfirmed()}
              />
              </span>
              <span className={styles.actionsSpacer} aria-hidden="true" />
              <div className={styles.chipWrap}>
                <button
                  className={styles.ghost}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={openMenu === "notes"}
                  onClick={() => void openNotePicker()}
                >
                  Open…
                </button>
              </div>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => beginNew(noteTypes, decks, typeKey, deckId)}
              >
                New
              </button>
              <button
                ref={saveButtonRef}
                className={styles.primary}
                type="submit"
                form={formId}
                disabled={busy}
              >
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={requestClose}
              >
                Close
              </button>
            </div>
        </div>
      </div>

      {confirmClose ? (
        <ArrowActionDialog
          label="Close without saving"
          onDismiss={dismissConfirmClose}
        >
          <header className={styles.dialogHeader}>
            <h2>Close without saving?</h2>
          </header>
          <p className={styles.hint}>
            This note has unsaved changes. Closing the editor discards them.
          </p>
          <footer className={styles.dialogActions}>
            <span className={styles.dialogSpacer} />
            <button
              className={styles.danger}
              type="button"
              onClick={closeEditor}
            >
              Discard and close
            </button>
            <button
              autoFocus
              className={styles.ghost}
              type="button"
              onClick={dismissConfirmClose}
            >
              Keep editing
            </button>
          </footer>
        </ArrowActionDialog>
      ) : null}

      {newDeckOpen ? (
        <NewDeckDialog
          decks={decks}
          onCreated={handleNewDeckCreated}
          onClose={closeNewDeck}
        />
      ) : null}

      {openMenu === "notes" ? (
        <div
          className={styles.dialogBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setOpenMenu(null);
            }
          }}
        >
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Open note"
          >
            <header className={styles.dialogHeader}>
              <h2>Open note</h2>
              <div className={styles.dialogHeaderActions}>
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close open note"
                  onClick={() => setOpenMenu(null)}
                >
                  ×
                </button>
              </div>
            </header>
            <input
              className={styles.pickerSearch}
              aria-label="Search notes"
              placeholder="Search notes…"
              value={pickerQuery}
              onChange={(event) => setPickerQuery(event.target.value)}
              autoFocus
            />
            {pickerBusy ? <p className={styles.hint}>Loading notes…</p> : null}
            <ul className={styles.pickerList}>
              {pickerResults.map((note) => (
                <li key={note.note_id}>
                  <button
                    className={styles.pickerItem}
                    type="button"
                    onClick={() => {
                      startEdit(note);
                      setOpenMenu(null);
                    }}
                  >
                    <span className={styles.notePreview}>{previewText(note)}</span>
                    <span className={styles.noteMeta}>
                      {noteTypes.find((type) => type.key === note.note_type)?.name ??
                        note.note_type}{" "}
                      · {note.cards.length} card
                      {note.cards.length === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
              {!pickerBusy && pickerResults.length === 0 ? (
                <li className={styles.hint}>No matching notes.</li>
              ) : null}
            </ul>
          </div>
        </div>
      ) : null}

      {previewOpen && selectedType ? (
        <FloatingWindow
          title="Preview"
          ariaLabel="Preview"
          closeLabel="Close preview"
          resizeLabel="Resize preview window"
          onClose={closePreview}
          container={bodyRef.current}
          modal={false}
          preferredWidthFraction={0.8}
          preferredHeightFraction={0.8}
          maxWidthFraction={0.8}
          maxHeightFraction={0.8}
          minWidth={420}
          minHeight={320}
          testId="preview-window"
          rememberBox={previewWindowBoxPreference}
          layerZIndex={elevatedOverlays ? 170 : 91}
          headerActions={
            <HelpButton
              topic="note-editor"
              hint="Preview shows the card as it will be reviewed, before saving."
              subject="preview"
            />
          }
        >
          <div className={styles.previewLayout}>
            {cards.length > 1 ? (
              <div className={styles.previewTabs} data-testid="preview-tabs">
                {cards.map((card, index) => (
                  <button
                    key={card.key}
                    className={
                      index === previewIndex
                        ? styles.previewTabActive
                        : styles.previewTab
                    }
                    type="button"
                    aria-pressed={index === previewIndex}
                    onClick={() => {
                      setPreviewIndex(index);
                      setPreviewFace("front");
                      // Each card starts unrevealed: revealing one card must
                      // not carry the answer onto the next.
                      setPreviewRevealed(false);
                      setPreviewSelected([]);
                      previewScrollRef.current?.scrollTo({ top: 0 });
                    }}
                  >
                    {isClozeType ? card.label : `Card ${index + 1}`}
                  </button>
                ))}
              </div>
            ) : null}
            <article className={styles.previewReviewCard}>
              <div
                className={styles.previewScroll}
                ref={previewScrollRef}
                data-testid="preview-scroll"
              >
                <div
                  className={`${styles.previewReviewBody} ${styles.previewScope}`}
                >
                  <style>{previewCss}</style>
                  <p className={styles.previewReviewKicker}>
                    {selectedType.name}
                    {previewTemplateName ? ` · ${previewTemplateName}` : ""}
                  </p>
                  <div className="card">
                    {preview.occlusion ? (
                      <div className={styles.previewReviewQuestion}>
                        <OcclusionCard
                          content={preview.occlusion}
                          revealed={previewRevealed}
                          controls={false}
                        />
                      </div>
                    ) : (
                      <>
                        {!previewRevealed ? (
                          <div className={styles.previewReviewQuestion}>
                            {preview.front.length ? (
                              <TemplateSegments
                                segments={preview.front}
                                choices={previewFrontChoices}
                                mode="select"
                                selection={
                                  selectedType?.allows_multiple_correct &&
                                  preview.choices.filter(
                                    (row) => row.isCorrect === true,
                                  ).length > 1
                                    ? "multiple"
                                    : "single"
                                }
                                selectedKeys={previewSelected}
                                onSelectionChange={setPreviewSelected}
                                disabled={previewRevealed}
                              />
                            ) : (
                              <span className={styles.placeholder}>
                                Empty front
                              </span>
                            )}
                          </div>
                        ) : null}

                        {previewRevealed ? (
                          <div className={styles.previewReviewAnswer}>
                            {preview.back.length ? (
                              <TemplateSegments
                                segments={preview.back}
                                choices={preview.choices}
                                mode="result"
                                selectedKeys={previewSelected}
                                correctAnswers={preview.correctAnswersText}
                              />
                            ) : (
                              <span className={styles.placeholder}>
                                Empty back
                              </span>
                            )}
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>

              </div>
              {/* The review bar is a fixed sibling below the scroll area, so
                  Show answer and the ratings never move with the card face. */}
              <div
                className={styles.previewReviewFooter}
                data-testid="preview-review-footer"
              >
                {previewRevealed ? (
                  <>
                    <div className={styles.previewReviewRatings}>
                      {(["Again", "Hard", "Good", "Easy"] as const).map(
                        (label) => (
                          <button
                            key={label}
                            className={styles.previewReviewRating}
                            type="button"
                            title="Preview only — nothing is recorded"
                            onClick={() => {
                              setPreviewRevealed(false);
                              setPreviewSelected([]);
                              previewScrollRef.current?.scrollTo({ top: 0 });
                            }}
                          >
                            <span>{label}</span>
                          </button>
                        ),
                      )}
                    </div>
                    <span className={styles.previewFooterMenu}>
                      <PreviewMenuButton />
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={styles.previewFooterSpacer}
                      aria-hidden="true"
                    />
                    <button
                      className={styles.previewReviewPrimary}
                      type="button"
                      onClick={() => {
                        setPreviewRevealed(true);
                        previewScrollRef.current?.scrollTo({ top: 0 });
                      }}
                    >
                      Show answer
                    </button>
                    <span className={styles.previewFooterMenuWide}>
                      <PreviewMenuButton />
                    </span>
                  </>
                )}
              </div>
            </article>
            <footer
              className={styles.previewCloseRow}
              data-testid="preview-close-row"
            >
              <span className={styles.dialogSpacer} />
              <button
                className={styles.primary}
                type="button"
                onClick={closePreview}
              >
                Close
              </button>
            </footer>
          </div>
        </FloatingWindow>
      ) : null}

      {pendingTypeChange && selectedType ? (
        <ArrowActionDialog
          role="alertdialog"
          label="Change note type"
          onDismiss={closePendingTypeChange}
        >
          <header className={styles.dialogHeader}>
            <h2>Change note type?</h2>
          </header>
          {(() => {
            const target = noteTypes.find(
              (type) => type.key === pendingTypeChange,
            );
            if (!target) {
              return null;
            }
            const lost = droppedPositionalValues(selectedType, target, fields);
            const crossToMc =
              selectedType.kind !== "multiple_choice" &&
              target.kind === "multiple_choice";
            return (
              <div className={styles.fieldDetails}>
                <p className={styles.dialogNote}>
                  “{selectedType.name}” ({selectedType.fields.length} fields) maps
                  its values by position onto “{target.name}” (
                  {target.fields.length} fields): field 1 to field 1, field 2 to
                  field 2, and so on. The change is applied when you save.
                </p>
                {crossToMc ? (
                  <p className={styles.fieldWarning} role="alert">
                    Moving to Multiple Choice can put the old second field into
                    choice 1; review the choices, the correct answer, and any
                    empty slots before saving.
                  </p>
                ) : null}
                {lost.length ? (
                  <p className={styles.fieldWarning} role="alert">
                    Values with no matching position will be dropped on save:{" "}
                    {lost.join(", ")}.
                  </p>
                ) : null}
              </div>
            );
          })()}
          <footer className={styles.dialogActions}>
            <span className={styles.dialogSpacer} />
            <button
              className={styles.primary}
              type="button"
              onClick={confirmTypeChange}
            >
              Change note type
            </button>
            <button
              autoFocus
              className={styles.ghost}
              type="button"
              onClick={closePendingTypeChange}
            >
              Cancel
            </button>
          </footer>
        </ArrowActionDialog>
      ) : null}

      {mediaMenu !== null ? (
        <ContextMenu
          x={mediaMenu.x}
          y={mediaMenu.y}
          label="Insert media"
          container={bodyRef.current}
          testId="editor-media-menu"
          layerZIndex={elevatedOverlays ? 180 : undefined}
          onClose={() => setMediaMenu(null)}
          items={[
            {
              label: "Choose from media library…",
              testId: "editor-insert-from-library",
              onSelect: chooseMediaFromLibrary,
            },
            {
              label: "Upload from this device…",
              testId: "editor-upload-media",
              onSelect: chooseMediaUpload,
            },
          ]}
        />
      ) : null}

      {mediaInsertTarget !== null ? (
        <MediaPickerDialog
          client={client}
          container={bodyRef.current}
          elevated={elevatedOverlays}
          mode="insert"
          onPick={insertPickedMedia}
          onClose={closeMediaInsertPicker}
        />
      ) : null}

      {mediaLinkTarget !== null ? (
        <MediaPickerDialog
          client={client}
          container={bodyRef.current}
          elevated={elevatedOverlays}
          onPick={linkMedia}
          onClose={closeMediaLinkPicker}
        />
      ) : null}

      {mediaLinkViewer !== null ? (
        <MediaLinkViewer
          mediaId={mediaLinkViewer.mediaId}
          label={mediaLinkViewer.label}
          container={bodyRef.current}
          onClose={() => setMediaLinkViewer(null)}
        />
      ) : null}

      {typePickerOpen ? (
        <NoteTypePickerDialog
          noteTypes={noteTypes}
          selectedKey={typeKey}
          blockedReasons={
            mode === "edit" && selectedNote
              ? Object.fromEntries(
                  noteTypes
                    .map((type) => [type.key, typeChangeBlocked(type)] as const)
                    .filter((entry): entry is [string, string] => Boolean(entry[1])),
                )
              : {}
          }
          onChoose={(key) => {
            setTypePickerOpen(false);
            const pending = requestTypeChange(key);
            if (!pending) {
              restoreProperties();
            }
          }}
          onManage={() => {
            setTypePickerOpen(false);
            setManageTypesOpen(true);
          }}
          onClose={closeTypePicker}
        />
      ) : null}

      {deckPickerOpen ? (
        <DeckPickerDialog
          decks={decks}
          currentDeckId={deckId || null}
          initialDeckId={deckPickerInitialId}
          title="Choose deck"
          submitLabel="Choose"
          helpTopic="note-editor"
          subject="deck picker"
          hint="Pick the deck for this note. The change is saved with the note."
          busy={busy}
          onConfirm={confirmDeck}
          onNewDeck={() => openNewDeck(true)}
          onClose={closeDeckPicker}
        />
      ) : null}

      {rescheduleCard ? (
        <RescheduleDialog
          cards={[rescheduleCard]}
          onApply={(changes) => {
            const change = changes[0];
            if (change === undefined) {
              return;
            }
            void applyReschedule(() =>
              client.rescheduleCard(rescheduleCard.cardId, change.body),
            );
          }}
          onApplyHistory={() => {
            void applyReschedule(() =>
              client.rescheduleCardsFromHistory([rescheduleCard.cardId]),
            );
          }}
          onClose={() => setRescheduleCard(null)}
        />
      ) : null}

      {cardInfoOpen && activeSavedCard && selectedNote ? (
        <CardInfoDialog
          card={activeSavedCard}
          noteTypeName={selectedType?.name ?? selectedNote.note_type}
          cardTypeLabel={cardTypeLabel}
          deckLabel={deckLabel}
          importanceText={storedImportanceText(activeSavedCard)}
          flag={activeFlag}
          suspended={activeSuspended}
          buried={activeBuried}
          noteGuid={selectedNote.guid}
          onCopy={(value, label) => void copyIdentifier(value, label)}
          onClose={() => {
            setCardInfoOpen(false);
            actionsTriggerRef.current?.focus();
          }}
        />
      ) : null}

      {cardTypeOpen ? (
        <CardTypeDialog
          cards={cards}
          selectedIndex={Math.min(previewIndex, Math.max(0, cards.length - 1))}
          busy={busy}
          onSelect={choosePreviewedCard}
          onEditTemplates={() => {
            setCardTypeOpen(false);
            openCardsDialog();
          }}
          onClose={closeCardTypeDialog}
        />
      ) : null}

      {manageTypesOpen ? (
        <ManageNoteTypesDialog
          noteTypes={noteTypes}
          onClose={() => {
            setManageTypesOpen(false);
            setTypePickerOpen(true);
          }}
          onChanged={async () => {
            await refreshReferenceData();
          }}
        />
      ) : null}

      {fieldsDialog && selectedType
        ? createPortal(
            <div
              className={`${styles.dialogBackdrop} ${styles.fieldsBackdrop}${
                elevatedOverlays ? ` ${styles.elevatedDialog}` : ""
              }`}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                  setFieldsDialog(false);
                }
              }}
            >
              <div
                className={`${styles.dialog} ${styles.fieldsWindow}`}
                role="dialog"
                aria-modal="true"
                aria-label={`Fields for ${selectedType.name}`}
                style={{
                  transform: `translate(${fieldsOffset.x}px, ${fieldsOffset.y}px)`,
                }}
              >
                <header
                  className={`${styles.dialogHeader} ${styles.cardsHeader}`}
                  onPointerDown={beginFieldsDrag}
                  onPointerMove={moveFieldsDrag}
                  onPointerUp={endFieldsDrag}
                  onPointerCancel={endFieldsDrag}
                >
                  <h2>Fields for {selectedType.name}</h2>
                  <div className={styles.dialogHeaderActions}>
                    <button
                      className={styles.dialogClose}
                      type="button"
                      aria-label="Detach window"
                      title="Open in its own window"
                      onClick={detachFieldsWindow}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <HelpButton
                      topic="note-types"
                      hint="Fields are the note's content slots; saving a built-in type copies it into your profile first."
                      subject="note-type fields"
                    />
                    <button
                      className={styles.dialogClose}
                      type="button"
                      aria-label="Close fields dialog"
                      onClick={() => setFieldsDialog(false)}
                    >
                      ×
                    </button>
                  </div>
                </header>
                <FieldsEditor
                  noteType={selectedType}
                  onSaved={handleFieldsSaved}
                  onClose={() => setFieldsDialog(false)}
                />
              </div>
            </div>,
            document.body,
          )
        : null}

      {cardsDialog && selectedType
        ? createPortal(
            <div
              className={`${styles.dialogBackdrop} ${styles.cardsBackdrop}${
                elevatedOverlays ? ` ${styles.elevatedDialog}` : ""
              }`}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                  closeCardsDialog();
                }
              }}
            >
          <div
            className={`${styles.dialog} ${styles.cardsWindow}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Card types for ${selectedType.name}`}
            style={{
              transform: `translate(${cardsOffset.x}px, ${cardsOffset.y}px)`,
            }}
          >
            <header
              className={`${styles.dialogHeader} ${styles.cardsHeader}`}
              onPointerDown={beginCardsDrag}
              onPointerMove={moveCardsDrag}
              onPointerUp={endCardsDrag}
              onPointerCancel={endCardsDrag}
            >
              <h2>Card types for {selectedType.name}</h2>
              <div className={styles.dialogHeaderActions}>
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Detach window"
                  title="Open in its own window"
                  onClick={detachCardsWindow}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                <HelpButton
                  topic="card-types"
                  hint="Each template creates one card type; saving updates every note of this type."
                  subject="card types"
                />
                <button
                  className={styles.dialogClose}
                  type="button"
                  aria-label="Close card types dialog"
                  onClick={closeCardsDialog}
                >
                  ×
                </button>
              </div>
            </header>
            <TemplatesEditor
              noteType={selectedType}
              sampleFields={fields}
              onSaved={handleNoteTypeSaved}
              onClose={closeCardsDialog}
            />
            {selectedNote?.cards.length ? (
              <section className={styles.savedCards}>
                <h3>Saved cards</h3>
                <ul>
                  {selectedNote.cards.map((card) => (
                    <li key={card.card_definition_id}>
                      <span className={styles.cardTemplateName}>{card.template}</span>
                      <span className={STATE_CLASSES[card.state]}>
                        {STATE_LABELS[card.state] ?? `State ${card.state}`}
                      </span>
                      <span>
                        {card.state === 0
                          ? "not yet studied"
                          : `due ${new Date(card.due).toLocaleDateString()}`}
                      </span>
                      <button
                        className={styles.link}
                        type="button"
                        disabled={busy}
                        onClick={() => void removeCard(card.card_definition_id)}
                      >
                        Delete card
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
            </div>,
            document.body,
          )
        : null}
        </>
      )}
    </section>
  );
}
