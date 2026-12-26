import type { AuthUser, SessionStateOut } from "@fsrs-cards/api-client";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { ActivityBar } from "./ActivityBar";
import { resolveActivityClick } from "./activity";
import { CommandPalette, type WorkbenchCommand } from "./CommandPalette";
import {
  FastAddDialog,
  type FastAddHandle,
} from "./fastAdd/FastAddDialog";
import { installFastAddShortcut } from "./fastAdd/installFastAddShortcut";
import {
  normalizeQuickNoteSelection,
  quickNoteSelectionFromDocument,
  type QuickNoteText,
} from "./fastAdd/selectionCapture";
import {
  primeNoteEditorCompose,
  resetNoteEditorComposeSeeds,
} from "./noteEditorComposeSeed";
import { FloatingWindow } from "./FloatingWindow";
import { HeldEventBus } from "./heldEvents";
import type { ReviewHistorySource } from "./events";
import { ReviewHistoryDialog } from "./ReviewHistoryDialog";
import { ContextualSidebar } from "./ContextualSidebar";
import { ExternalBackupBanner } from "./ExternalBackupBanner";
import { defaultLayout, migrateLayout } from "./layout/migrate";
import {
  clampSidebarWidth,
  DEFAULT_DECK_COLUMNS,
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  MAX_SIDEBAR_WIDTH,
  MIN_SECONDARY_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  type ActivityId,
  type DeckColumns,
  type Layout,
} from "./layout/schema";
import { loadLayout, saveLayout } from "./layout/storage";
import { PANEL_REGISTRY, createPanelInstance } from "./panelRegistry";
import { ensureReferenceData } from "./referenceData";
import {
  getOverviewDeck,
  getOverviewScope,
  setOverviewScope,
} from "./overviewScope";
import {
  setPendingBrowseNotesIntent,
  type BrowseNotesIntent,
} from "./browseNotesIntent";
import { setPendingSemanticIndexIntent } from "./semanticIndexIntent";
import { useSemanticIndex } from "./SemanticIndexProvider";
import {
  setPendingBrowseSearchIntent,
  type BrowseSearchIntent,
} from "./browseSearchIntent";
import {
  setPendingQuickSearchIntent,
  type QuickSearchIntent,
} from "./quickSearchIntent";
import { resetReviewScope, setReviewScope } from "./reviewScope";
import {
  handOffStudyPresentation,
  readStudyPresentationMode,
  type StudyPresentationMode,
} from "./studyPresentation";
import {
  resolveCloseShortcut,
  resolveSaveShortcut,
} from "./saveShortcut";
import { isReviewLive } from "./reviewSurface";
import { overviewDeckLabel, reviewStartTarget } from "./reviewStart";
import { isStartReviewShortcutEvent } from "./startReviewShortcut";
import {
  clearPendingAdHocReview,
  startAdHocReview,
} from "./adHocReview";
import { getReviewCardDeck } from "./reviewCardScope";
import { clearReviewEditorReturn } from "./reviewEditorReturn";
import { refreshReviewTrailForNote } from "./reviewTrailRefresh";
import { hasPendingGuestBatch } from "./guestBatch";
import {
  QuickFindWindow,
  type QuickFindEditRequest,
  type QuickFindHandle,
  type QuickFindSnapshot,
} from "./quickFind/QuickFindWindow";
import { installQuickFindShortcut } from "./quickFind/installQuickFindShortcut";
import { switchToProfile } from "./profile/profileSwitch";
import { SecondarySidebar } from "./SecondarySidebar";
import { StatusBar } from "./StatusBar";
import { DocumentsPickerDialog } from "../panels/documents/DocumentsPickerDialog";
import { ProfilePicker } from "./profile/ProfilePicker";
import type { ProfileSummary } from "../platform";
import {
  setPendingExportIntent,
  type TransferExportIntent,
} from "./transferExport";
import type { PanelInstance, PanelServices, PanelType } from "./types";
import { registerThemeRoot } from "../theme/theme";
import {
  applyCardFontScale,
  installCardFontScaleShortcuts,
  loadCardFontScale,
  registerCardFontRoot,
} from "../theme/cardFontScale";
import styles from "./Workbench.module.css";

type DockviewPanelParams = { instance: PanelInstance };

class PanelErrorBoundary extends Component<
  { title: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A workbench panel failed to render", error, info);
  }

  render() {
    if (this.state.error !== null) {
      return (
        <div className={styles.panelError} role="alert">
          <h3>{this.props.title} could not be displayed</h3>
          <p>{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PanelHost(props: IDockviewPanelProps) {
  const { instance } = props.params as DockviewPanelParams;
  const Component = PANEL_REGISTRY[instance.type].component;
  const { api, containerApi } = props;
  // Panels that listen on the window (Session History's Ctrl/Cmd+A) must only
  // act while their pane is the active one. Dockview can activate the panel
  // before this view mounts, so seed from the live API and resync once the
  // subscription is in place.
  const [active, setActive] = useState(
    () => containerApi.activePanel?.id === api.id,
  );
  useEffect(() => {
    const sync = () => setActive(containerApi.activePanel?.id === api.id);
    sync();
    const subscription = containerApi.onDidActivePanelChange(sync);
    return () => subscription.dispose();
  }, [api, containerApi]);
  return (
    <PanelErrorBoundary title={instance.title ?? instance.type}>
      <Component instance={instance} active={active} />
    </PanelErrorBoundary>
  );
}

function HeaderIcon({
  label,
  path,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  path: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

const dockviewComponents: Record<PanelType, typeof PanelHost> = {
  welcome: PanelHost,
  notes: PanelHost,
  browser: PanelHost,
  browse: PanelHost,
  review: PanelHost,
  history: PanelHost,
  statistics: PanelHost,
  "graphics-statistics": PanelHost,
  "fsrs-stats": PanelHost,
  settings: PanelHost,
  weighted: PanelHost,
  "revision-simulator": PanelHost,
  "revision-scheduler": PanelHost,
  transfer: PanelHost,
  "deck-summary": PanelHost,
  "deck-options": PanelHost,
  "note-types": PanelHost,
  overview: PanelHost,
  "assistant-inbox": PanelHost,
  "related-notes": PanelHost,
  "quick-search": PanelHost,
  media: PanelHost,
  simulation: PanelHost,
  "recycle-bin": PanelHost,
  profiles: PanelHost,
  documents: PanelHost,
  "documents-read": PanelHost,
  "documents-browser": PanelHost,
};

/**
 * The floating Review Deck Options body. The instance is ephemeral: it is not
 * part of `panelsRef` and never reaches the saved Dockview layout.
 */
interface ReviewDeckOptionsState {
  deckId: string;
  reviewPanelId: string;
  instance: PanelInstance;
  container: Element | null;
}

/**
 * The floating Quick Find overlay. It is shell-owned so it can open from any
 * pane, and it keeps the Review pane it will grade into and re-focus on close.
 */
interface QuickFindState {
  container: Element | null;
  targetReviewPanelId: string | null;
  /** Every Review pane notified at open; the same set receives the close. */
  overlayPanelIds: string[];
  opener: HTMLElement | null;
  openerDocument: Document;
  /** Session state restored when returning from an editor Quick Find opened. */
  restore: QuickFindSnapshot | null;
}

/** Quick Find suspended while the note editor it opened is on screen. */
interface QuickFindReturn {
  context: QuickFindState;
  snapshot: QuickFindSnapshot;
  notesPanelId: string | null;
}

const DeckOptionsPanelComponent = PANEL_REGISTRY["deck-options"].component;

export function Workbench({
  services,
  user,
  onSignOut,
}: {
  services: PanelServices;
  user?: AuthUser | null;
  onSignOut?: () => void;
}) {
  const semanticIndex = useSemanticIndex();
  const apiRef = useRef<DockviewApi | null>(null);
  const panelsRef = useRef<PanelInstance[]>([]);
  const activePanelRef = useRef<string | null>(null);
  const activityRef = useRef<ActivityId>("home");
  const sidebarRef = useRef(true);
  const sidebarWidthRef = useRef(DEFAULT_SIDEBAR_WIDTH);
  const sidebarDragRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const secondarySidebarRef = useRef(false);
  const secondarySidebarWidthRef = useRef(DEFAULT_SECONDARY_SIDEBAR_WIDTH);
  const secondarySidebarDragRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const deckColumnsRef = useRef<DeckColumns>({ ...DEFAULT_DECK_COLUMNS });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSelectedDeckRef = useRef<string | null>(null);
  const fastAddOpenRef = useRef(false);
  // The window key listener is registered before the review callbacks exist;
  // the ref forwards Ctrl/Cmd+L to the latest start-or-resume implementation.
  const startReviewRef = useRef<() => void>(() => {});
  /**
   * The Review pane the Notes editor was opened from, when `note.editRequested`
   * arrived while Review was active. Closing the editor by any path returns
   * here, so an edit during a review round trip lands back on the same card.
   */
  const editorReturnRef = useRef<PanelInstance | null>(null);
  /** Last known Dockview location of each pane, to spot a popout closing. */
  const panelLocationsRef = useRef<Map<string, string>>(new Map());

  const [panels, setPanelsState] = useState<PanelInstance[]>([]);
  const [activePanelId, setActivePanelId] = useState<string | null>(null);
  const [activity, setActivityState] = useState<ActivityId>("home");
  const [sidebarOpen, setSidebarOpenState] = useState(true);
  const [sidebarWidth, setSidebarWidthState] = useState(
    DEFAULT_SIDEBAR_WIDTH,
  );
  const [secondarySidebarOpen, setSecondarySidebarOpenState] = useState(false);
  const [secondarySidebarWidth, setSecondarySidebarWidthState] = useState(
    DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  );
  const [deckColumns, setDeckColumnsState] = useState<DeckColumns>({
    ...DEFAULT_DECK_COLUMNS,
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [documentsPickerOpen, setDocumentsPickerOpen] = useState(false);
  const [selectedDocumentFolderId, setSelectedDocumentFolderId] = useState<
    string | null
  >(null);
  const [historyTarget, setHistoryTarget] = useState<{
    cardId: string;
    cardLabel?: string | null;
    source?: ReviewHistorySource;
    panelId?: string;
  } | null>(null);
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [profilePickerCreate, setProfilePickerCreate] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState(
    user?.display_name ?? "",
  );
  useEffect(() => {
    setProfileDisplayName(user?.display_name ?? "");
  }, [user?.display_name]);
  useEffect(() => {
    applyCardFontScale(loadCardFontScale());
  }, [user?.user_id]);
  useEffect(() => {
    // A pending Quick Note handoff is content and must not cross profiles.
    resetNoteEditorComposeSeeds();
  }, [user?.user_id]);
  useEffect(() => {
    return services.events.on("profile.renamed", ({ name }) =>
      setProfileDisplayName(name),
    );
  }, [services.events]);
  const [fastAddOpen, setFastAddOpen] = useState(false);
  const [fastAddDeckId, setFastAddDeckId] = useState<string | null>(null);
  const [fastAddSelection, setFastAddSelection] =
    useState<QuickNoteText | null>(null);
  const [fastAddContainer, setFastAddContainer] = useState<Element | null>(
    null,
  );
  const fastAddHandleRef = useRef<FastAddHandle | null>(null);
  const fastAddContainerRef = useRef<Element | null>(null);
  /** Review panes notified when Quick Add opened; the same set gets the close. */
  const fastAddOverlayPanelIdsRef = useRef<string[]>([]);
  const fastAddEvents = useMemo(
    () => new HeldEventBus(services.events),
    [services.events],
  );
  const [statusHint, setStatusHint] = useState<string | null>(null);
  // Panes replace each other, so "previous pane" means the last pane shown,
  // even when opening another panel removed it. History keeps the full
  // instance so Back/Forward and the editor's Close can restore it.
  const paneHistoryRef = useRef<{ entries: PanelInstance[]; index: number }>({
    entries: [],
    index: -1,
  });
  const [paneNav, setPaneNav] = useState({ back: false, forward: false });
  const [layoutReady, setLayoutReady] = useState(false);
  const reviewDeckOptionsRef = useRef<ReviewDeckOptionsState | null>(null);
  const [reviewDeckOptions, setReviewDeckOptionsState] =
    useState<ReviewDeckOptionsState | null>(null);
  const quickFindRef = useRef<QuickFindState | null>(null);
  const [quickFind, setQuickFindState] = useState<QuickFindState | null>(null);
  const quickFindHandleRef = useRef<QuickFindHandle | null>(null);
  /** Pending return trip when an editor opened from Quick Find closes. */
  const quickFindReturnRef = useRef<QuickFindReturn | null>(null);
  /** The Review pane Ctrl+F will grade into, even after focus moves away. */
  const lastReviewPanelIdRef = useRef<string | null>(null);

  const setReviewDeckOptions = useCallback(
    (next: ReviewDeckOptionsState | null) => {
      reviewDeckOptionsRef.current = next;
      setReviewDeckOptionsState(next);
    },
    [],
  );

  /** Whether the active pane in one window is Browse (which owns Ctrl+F). */
  const browseActiveInWindow = useCallback((win: Window): boolean => {
    const api = apiRef.current;
    if (api) {
      for (const panel of panelsRef.current) {
        if (panel.type !== "browse") {
          continue;
        }
        const view = api.getPanel(panel.id);
        if (!view) {
          continue;
        }
        try {
          if (view.api.getWindow() !== win) {
            continue;
          }
        } catch {
          continue;
        }
        if (view.api.isActive) {
          return true;
        }
      }
    }
    const active = win.document.activeElement;
    return (
      active !== null &&
      typeof (active as Element).closest === "function" &&
      (active as Element).closest('[data-testid="browse-panel"]') !== null
    );
  }, []);

  /**
   * Open Quick Find over the active pane's document. The target Review pane is
   * the active one when Review has focus, otherwise the last Review pane shown.
   */
  const openQuickFind = useCallback(
    (pressedWindow: Window, restore: QuickFindSnapshot | null = null) => {
      if (quickFindRef.current) {
        quickFindHandleRef.current?.focusSearch();
        return;
      }
      if (restore === null) {
        quickFindReturnRef.current = null;
      }
      const api = apiRef.current;
      const activeId = activePanelRef.current;
      const instance = activeId
        ? panelsRef.current.find((panel) => panel.id === activeId) ?? null
        : null;
      let ownerDocument = pressedWindow.document;
      if (instance && api) {
        const view = api.getPanel(instance.id);
        if (view) {
          try {
            ownerDocument = view.api.getWindow().document;
          } catch {
            ownerDocument = pressedWindow.document;
          }
        }
      }
      const remembered = lastReviewPanelIdRef.current;
      const targetReviewPanelId =
        instance?.type === "review"
          ? instance.id
          : remembered &&
              panelsRef.current.some((panel) => panel.id === remembered)
            ? remembered
            : null;
      // A popout's activeElement belongs to another realm, so duck-type it.
      const active = ownerDocument.activeElement;
      const opener =
        active !== null &&
        active !== ownerDocument.body &&
        typeof (active as HTMLElement).focus === "function"
          ? (active as HTMLElement)
          : null;
      const overlayPanelIds = panelsRef.current
        .filter((panel) => panel.type === "review")
        .map((panel) => panel.id);
      const next: QuickFindState = {
        container: ownerDocument.body,
        targetReviewPanelId,
        overlayPanelIds,
        opener,
        openerDocument: ownerDocument,
        restore,
      };
      quickFindRef.current = next;
      setQuickFindState(next);
      for (const panelId of overlayPanelIds) {
        services.events.emit("review.overlayOpened", {
          panelId,
          overlay: "quick-find",
        });
      }
    },
    [services.events],
  );

  const closeQuickFind = useCallback(
    (options?: { keepFocus?: boolean }) => {
      const current = quickFindRef.current;
      if (!current) {
        return;
      }
      quickFindRef.current = null;
      setQuickFindState(null);
      for (const panelId of current.overlayPanelIds) {
        services.events.emit("review.overlayClosed", {
          panelId,
          overlay: "quick-find",
        });
      }
      // A confirmed handoff already focused Review and may be waiting for a
      // Review pane to mount to start the guest batch. Restoring the old
      // opener would steal focus from the pane that now owns the batch. The
      // pending check covers a no-target handoff whose focus event arrived
      // before Review was ready.
      if (
        options?.keepFocus ||
        (current.targetReviewPanelId === null && hasPendingGuestBatch())
      ) {
        return;
      }
      // The opener's own document decides where focus returns, so a popout
      // restores its card instead of the main window's.
      const doc = current.openerDocument;
      const opener = current.opener;
      window.setTimeout(() => {
        if (
          opener?.isConnected &&
          opener.ownerDocument === doc &&
          opener !== doc.body
        ) {
          opener.focus({ preventScroll: true });
          return;
        }
        doc
          .querySelector<HTMLElement>('[data-testid="review-panel"]')
          ?.focus({ preventScroll: true });
      }, 0);
    },
    [services.events],
  );

  /**
   * Edit a note from Quick Find: remember the overlay's search and selection,
   * close it, and open the Notes editor. Closing that editor removes its pane
   * and reopens Quick Find in the same state.
   */
  const requestQuickFindEdit = useCallback(
    (request: QuickFindEditRequest) => {
      const context = quickFindRef.current;
      if (!context) {
        return;
      }
      quickFindReturnRef.current = {
        context: { ...context },
        snapshot: request.snapshot,
        notesPanelId: null,
      };
      closeQuickFind({ keepFocus: true });
      services.events.emit("note.editRequested", { noteId: request.noteId });
      const notesPanel = panelsRef.current.find(
        (panel) => panel.type === "notes",
      );
      if (notesPanel && quickFindReturnRef.current) {
        quickFindReturnRef.current.notesPanelId = notesPanel.id;
      } else {
        quickFindReturnRef.current = null;
      }
    },
    [closeQuickFind, services.events],
  );

  const restoreQuickFindAfterEditor = useCallback(
    (notesPanelId: string) => {
      const pending = quickFindReturnRef.current;
      if (!pending || pending.notesPanelId !== notesPanelId) {
        return;
      }
      quickFindReturnRef.current = null;
      if (quickFindRef.current) {
        return;
      }
      let targetWindow: Window =
        pending.context.openerDocument.defaultView ?? window;
      const activeId = activePanelRef.current;
      const instance = activeId
        ? panelsRef.current.find((panel) => panel.id === activeId)
        : undefined;
      const api = apiRef.current;
      if (instance && api) {
        const view = api.getPanel(instance.id);
        if (view) {
          try {
            targetWindow = view.api.getWindow();
          } catch {
            // The pane's window is gone; fall back to the opener document.
          }
        }
      }
      openQuickFind(targetWindow, pending.snapshot);
    },
    [openQuickFind],
  );

  /**
   * Wait for the restored pane to commit and its listeners to attach before
   * reopening Quick Find over it.
   */
  const scheduleQuickFindRestore = useCallback(
    (notesPanelId: string) => {
      const pending = quickFindReturnRef.current;
      if (!pending || pending.notesPanelId !== notesPanelId) {
        return;
      }
      window.requestAnimationFrame(() => {
        window.setTimeout(
          () => restoreQuickFindAfterEditor(notesPanelId),
          0,
        );
      });
    },
    [restoreQuickFindAfterEditor],
  );

  // Remember the last Review pane so Quick Find can grade into it even after
  // another pane takes focus.
  useEffect(() => {
    const instance = panels.find((panel) => panel.id === activePanelId);
    if (instance?.type === "review") {
      lastReviewPanelIdRef.current = instance.id;
    }
  }, [activePanelId, panels]);

  // A removed target pane cannot receive the trail or timer events; close the
  // overlay rather than leave it grading into nowhere.
  useEffect(() => {
    const current = quickFindRef.current;
    if (
      current?.targetReviewPanelId &&
      !panels.some((panel) => panel.id === current.targetReviewPanelId)
    ) {
      closeQuickFind();
    }
  }, [closeQuickFind, panels]);

  useEffect(() => {
    return installQuickFindShortcut({
      ownerWindow: window,
      quickFindOpen: () => quickFindRef.current !== null,
      focusSearch: () => quickFindHandleRef.current?.focusSearch(),
      open: () => openQuickFind(window),
      browseActive: () => browseActiveInWindow(window),
    });
  }, [browseActiveInWindow, openQuickFind]);

  const setPanels = useCallback((next: PanelInstance[]) => {
    panelsRef.current = next;
    setPanelsState(next);
  }, []);

  const openProfilePicker = useCallback((create: boolean) => {
    setProfilePickerCreate(create);
    setProfilePickerOpen(true);
  }, []);

  const switchProfile = useCallback(
    async (profile: ProfileSummary) => {
      await switchToProfile(services, profile);
    },
    [services],
  );

  const setActivePanel = useCallback((next: string | null) => {
    activePanelRef.current = next;
    setActivePanelId(next);
  }, []);

  const setActivity = useCallback((next: ActivityId) => {
    activityRef.current = next;
    setActivityState(next);
  }, []);

  const setSidebarOpen = useCallback((next: boolean) => {
    sidebarRef.current = next;
    setSidebarOpenState(next);
  }, []);

  const setSidebarWidth = useCallback((next: number) => {
    const width = clampSidebarWidth(next);
    sidebarWidthRef.current = width;
    setSidebarWidthState(width);
  }, []);

  const setSecondarySidebarOpen = useCallback((next: boolean) => {
    secondarySidebarRef.current = next;
    setSecondarySidebarOpenState(next);
  }, []);

  const setSecondarySidebarWidth = useCallback((next: number) => {
    const width = clampSidebarWidth(next, MIN_SECONDARY_SIDEBAR_WIDTH);
    secondarySidebarWidthRef.current = width;
    setSecondarySidebarWidthState(width);
  }, []);

  const setDeckColumns = useCallback((next: DeckColumns) => {
    deckColumnsRef.current = next;
    setDeckColumnsState(next);
  }, []);

  const buildLayout = useCallback(
    (): Layout => ({
      version: LAYOUT_VERSION,
      panels: panelsRef.current,
      activePanelId: activePanelRef.current,
      dockview: apiRef.current?.toJSON() ?? null,
      shell: {
        activity: activityRef.current,
        sidebarOpen: sidebarRef.current,
        sidebarWidth: sidebarWidthRef.current,
        secondarySidebarOpen: secondarySidebarRef.current,
        secondarySidebarWidth: secondarySidebarWidthRef.current,
        deckColumns: deckColumnsRef.current,
      },
    }),
    [],
  );

  const saveNow = useCallback(() => {
    if (panelsRef.current.length === 0) {
      return;
    }
    saveLayout(buildLayout());
  }, [buildLayout]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
    }
    saveTimer.current = setTimeout(saveNow, 250);
  }, [saveNow]);

  useEffect(() => {
    scheduleSave();
  }, [deckColumns, scheduleSave]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
      }
      saveNow();
    };
  }, [saveNow]);

  useEffect(() => {
    function onBeforeUnload() {
      saveNow();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveNow]);

  // Keep the Notes editor's shared reference cache current even when no editor
  // is open, so the next E never paints stale note types, decks, or tags.
  useEffect(() => {
    const refresh = () => {
      void ensureReferenceData(services.client, { maxAgeMs: 0 }).catch(
        () => undefined,
      );
    };
    const unsubscribes = [
      services.events.on("library.changed", refresh),
      services.events.on("decks.changed", refresh),
      services.events.on("settings.changed", refresh),
      services.events.on("note.saved", refresh),
      // The Notes editor replaces the Review pane, so the graded-card trail
      // refreshes here while Review is unmounted. Its subscribers repaint the
      // past card with the saved fields.
      services.events.on("note.saved", ({ noteId }) => {
        void refreshReviewTrailForNote(services.client, noteId).catch(
          () => undefined,
        );
      }),
    ];
    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [services.client, services.events]);

  // The Notes chunk is the only panel E opens; warm it while Review is up so
  // the first press does not wait for the module graph.
  const notesPrewarmedRef = useRef(false);
  const reviewPresent = panels.some((panel) => panel.type === "review");
  useEffect(() => {
    if (!reviewPresent || notesPrewarmedRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      notesPrewarmedRef.current = true;
      void PANEL_REGISTRY["notes"].preload?.();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [reviewPresent]);

  // The Overview summary takes over Review's Focus/Theater surface on Escape;
  // warm its chunk while Review is up so the handoff renders synchronously.
  const overviewPrewarmedRef = useRef(false);
  useEffect(() => {
    if (!reviewPresent || overviewPrewarmedRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      overviewPrewarmedRef.current = true;
      void PANEL_REGISTRY["overview"].preload?.();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [reviewPresent]);

  /** The deck a Fast Add started from: the active pane, else the sidebar. */
  const resolveContextDeck = useCallback((): string | null => {
    const panel = panelsRef.current.find(
      (candidate) => candidate.id === activePanelRef.current,
    );
    if (panel?.type === "overview") {
      return getOverviewDeck();
    }
    if (panel?.type === "review") {
      return getReviewCardDeck();
    }
    return lastSelectedDeckRef.current;
  }, []);

  const openFastAdd = useCallback(
    (
      pressedWindow?: Window,
      context?: { selectionText?: string; deckId?: string | null },
    ) => {
      if (fastAddOpenRef.current) {
        // A second chord returns to the open window instead of opening another.
        fastAddHandleRef.current?.focusQuestion();
        fastAddContainerRef.current?.ownerDocument.defaultView?.focus();
        return;
      }
      const doc = pressedWindow?.document ?? window.document;
      const container = doc.body;
      fastAddContainerRef.current = container;
      setFastAddContainer(container);
      const captured =
        context?.selectionText !== undefined
          ? normalizeQuickNoteSelection(context.selectionText)
          : quickNoteSelectionFromDocument(doc);
      setFastAddSelection(
        captured !== null && captured.text !== "" ? captured : null,
      );
      setFastAddDeckId(context?.deckId ?? resolveContextDeck());
      const reviewIds = panelsRef.current
        .filter((panel) => panel.type === "review")
        .map((panel) => panel.id);
      fastAddOverlayPanelIdsRef.current = reviewIds;
      for (const panelId of reviewIds) {
        services.events.emit("review.overlayOpened", {
          panelId,
          overlay: "fast-add",
        });
      }
      fastAddEvents.hold();
      fastAddOpenRef.current = true;
      setFastAddOpen(true);
    },
    [fastAddEvents, resolveContextDeck, services.events],
  );

  const closeFastAdd = useCallback(() => {
    fastAddOpenRef.current = false;
    setFastAddOpen(false);
    const reviewIds = fastAddOverlayPanelIdsRef.current;
    fastAddOverlayPanelIdsRef.current = [];
    for (const panelId of reviewIds) {
      services.events.emit("review.overlayClosed", {
        panelId,
        overlay: "fast-add",
      });
    }
    fastAddEvents.release();
    fastAddContainerRef.current = null;
    setFastAddContainer(null);
    setFastAddSelection(null);
  }, [fastAddEvents, services.events]);

  useEffect(() => {
    return installFastAddShortcut({
      ownerWindow: window,
      fastAddOpen: () => fastAddOpenRef.current,
      focusQuestion: () => {
        fastAddHandleRef.current?.focusQuestion();
        fastAddContainerRef.current?.ownerDocument.defaultView?.focus();
      },
      open: () => openFastAdd(window),
    });
  }, [openFastAdd]);

  // A pane can hand selected study text to Quick Add from its context menu.
  useEffect(() => {
    return services.events.on(
      "fastAdd.openRequested",
      ({ text, deckId, panelId }) => {
        const view = panelId
          ? apiRef.current?.getPanel(panelId)
          : undefined;
        openFastAdd(view?.api.getWindow() ?? window, {
          selectionText: text,
          deckId,
        });
      },
    );
  }, [openFastAdd, services.events]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.isComposing) {
        return;
      }
      if (
        resolveSaveShortcut({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          altGraph: event.getModifierState("AltGraph"),
        })
      ) {
        // The focused editor performs the save. This handler only keeps the
        // browser's Save Page dialog out of the app when nothing claims it.
        event.preventDefault();
        return;
      }
      if (
        resolveCloseShortcut({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          altGraph: event.getModifierState("AltGraph"),
        })
      ) {
        // The focused editor or window performs the close. This handler only
        // keeps the browser from closing its tab or window when nothing does.
        event.preventDefault();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (fastAddOpenRef.current) {
          return;
        }
        const modal = document.querySelector(
          '[role="dialog"][aria-modal="true"]',
        );
        if (
          modal &&
          modal.getAttribute("aria-label") !== "Command palette"
        ) {
          return;
        }
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (isStartReviewShortcutEvent(event)) {
        // Refuse over Fast Add and every modal, including the palette: the
        // palette's "Start or resume review" command is the browser fallback.
        if (
          event.defaultPrevented ||
          fastAddOpenRef.current ||
          document.querySelector('[role="dialog"][aria-modal="true"]')
        ) {
          return;
        }
        event.preventDefault();
        startReviewRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const refreshPaneHistoryState = useCallback(() => {
    const { entries, index } = paneHistoryRef.current;
    const back = index > 0;
    const forward = index >= 0 && index < entries.length - 1;
    setPaneNav((current) =>
      current.back === back && current.forward === forward
        ? current
        : { back, forward },
    );
  }, []);

  /** Appends a pane to the navigation history, dropping any forward branch. */
  const recordPane = useCallback(
    (instance: PanelInstance) => {
      const history = paneHistoryRef.current;
      if (history.entries[history.index]?.id === instance.id) {
        return;
      }
      const entries = [
        ...history.entries.slice(0, history.index + 1),
        instance,
      ].slice(-40);
      paneHistoryRef.current = { entries, index: entries.length - 1 };
      refreshPaneHistoryState();
    },
    [refreshPaneHistoryState],
  );

  /**
   * Shows a pane in the active group, replacing what is there. Reuses the
   * instance's id so a pane restored from history keeps its identity.
   */
  const showPanelInstance = useCallback(
    (instance: PanelInstance) => {
      const api = apiRef.current;
      if (!api) {
        return;
      }
      const existing = api.getPanel(instance.id);
      if (existing) {
        existing.api.setActive();
        setActivePanel(instance.id);
        return;
      }
      const active = api.activePanel;
      const activeGroup =
        active && active.api.location.type !== "popout"
          ? active.group
          : undefined;
      if (active && activeGroup) {
        api.addPanel({
          id: instance.id,
          component: instance.type,
          title: instance.title,
          params: { instance },
          position: { referenceGroup: activeGroup, direction: "within" },
        });
        api.removePanel(active);
        setPanels([
          ...panelsRef.current.filter((panel) => panel.id !== active.id),
          instance,
        ]);
      } else {
        // A detached active pane is not a target; put the new pane in any
        // remaining grid group so it cannot open inside the popout window.
        const gridGroup = api.groups.find(
          (candidate) => candidate.api.location.type === "grid",
        );
        api.addPanel({
          id: instance.id,
          component: instance.type,
          title: instance.title,
          params: { instance },
          ...(gridGroup
            ? {
                position: {
                  referenceGroup: gridGroup,
                  direction: "within" as const,
                },
              }
            : {}),
        });
        setPanels([...panelsRef.current, instance]);
      }
      setActivePanel(instance.id);
      scheduleSave();
    },
    [scheduleSave, setActivePanel, setPanels],
  );

  /**
   * Opens a panel in the active group and removes what was there. The central
   * area has no tabs: one panel per group, and opening another replaces it.
   * Splitting is explicit through the palette's pane commands.
   */
  const addPanel = useCallback(
    (type: PanelType, config?: PanelInstance["config"]) => {
      const instance = createPanelInstance(
        type,
        config ? { config } : {},
      );
      showPanelInstance(instance);
      recordPane(instance);
      return instance.id;
    },
    [recordPane, showPanelInstance],
  );

  const navigatePane = useCallback(
    (step: -1 | 1) => {
      const history = paneHistoryRef.current;
      const index = history.index + step;
      const entry = history.entries[index];
      if (!entry) {
        return;
      }
      paneHistoryRef.current = { ...history, index };
      refreshPaneHistoryState();
      showPanelInstance(entry);
    },
    [refreshPaneHistoryState, showPanelInstance],
  );

  /** Splits the active panel's group in two; each group keeps a single panel. */
  const splitPanel = useCallback(
    (direction: "right" | "below") => {
      const api = apiRef.current;
      const active = api?.activePanel;
      if (!api || !active) {
        return;
      }
      const source = panelsRef.current.find((panel) => panel.id === active.id);
      if (!source) {
        return;
      }
      const instance = createPanelInstance(source.type, {
        config: source.config,
      });
      const created = api.addPanel({
        id: instance.id,
        component: instance.type,
        title: instance.title,
        params: { instance },
        position: { referencePanel: active.id, direction },
      });
      created.api.setActive();
      // A palette command closes after running; its focus trap restores focus
      // to the element that opened the palette, so reactivate the new pane
      // once that focus restore has run.
      requestAnimationFrame(() => {
        api.getPanel(instance.id)?.api.setActive();
      });
      setPanels([...panelsRef.current, instance]);
      setActivePanel(instance.id);
      scheduleSave();
    },
    [scheduleSave, setActivePanel, setPanels],
  );

  /**
   * The pane to hand back to after the Notes editor closes. Only an edit
   * opened from Review sets this; every other opener clears it.
   */
  const rememberEditorOrigin = useCallback((origin: PanelInstance | undefined) => {
    editorReturnRef.current = origin?.type === "review" ? origin : null;
  }, []);

  /**
   * Close the Notes editor and hand the workspace back to the Review pane it
   * was opened from, restoring that pane when opening the editor replaced it.
   * Returns false when there is no Review origin, so callers keep their normal
   * close behavior.
   */
  const returnToEditorOrigin = useCallback(
    (notesPanelId: string): boolean => {
      const origin = editorReturnRef.current;
      const api = apiRef.current;
      if (!origin || !api) {
        return false;
      }
      const notesInstance = panelsRef.current.find(
        (panel) => panel.id === notesPanelId,
      );
      if (notesInstance?.type !== "notes") {
        return false;
      }
      const notesView = api.getPanel(notesPanelId);
      if (!notesView) {
        return false;
      }
      editorReturnRef.current = null;
      const originView = api.getPanel(origin.id);
      if (originView) {
        // The Review pane never unmounted, so no return mount will consume the
        // card record; drop it rather than pin a stale card the next time.
        clearReviewEditorReturn(origin.id);
        if (originView.api.location.type === "popout") {
          try {
            originView.api.location.getWindow().focus();
          } catch {
            // The detached Review window is already gone; activation below
            // still restores the pane in its group.
          }
        }
        originView.api.setActive();
      } else if (notesView.api.location.type === "popout") {
        // A detached editor window cannot host the return pane: dock Review in
        // the grid, as a panel opened while a popout was active would.
        const gridGroup = api.groups.find(
          (group) => group.api.location.type === "grid",
        );
        api.addPanel({
          id: origin.id,
          component: origin.type,
          title: origin.title,
          params: { instance: origin },
          ...(gridGroup
            ? {
                position: {
                  referenceGroup: gridGroup,
                  direction: "within" as const,
                },
              }
            : {}),
        });
      } else {
        // Fill the closed editor's group so a split layout keeps every other
        // group untouched.
        api.addPanel({
          id: origin.id,
          component: origin.type,
          title: origin.title,
          params: { instance: origin },
          position: { referenceGroup: notesView.group, direction: "within" },
        });
      }
      api.removePanel(notesView);
      setPanels([
        ...panelsRef.current.filter(
          (panel) => panel.id !== notesPanelId && panel.id !== origin.id,
        ),
        origin,
      ]);
      setActivePanel(origin.id);
      // Drop the editor and any forward branch; Review is the current entry.
      const entries = paneHistoryRef.current.entries.filter(
        (entry) => entry.id !== notesPanelId && entry.id !== origin.id,
      );
      paneHistoryRef.current = {
        entries: [...entries, origin],
        index: entries.length,
      };
      refreshPaneHistoryState();
      scheduleSave();
      return true;
    },
    [refreshPaneHistoryState, scheduleSave, setActivePanel, setPanels],
  );

  const closeActivePane = useCallback(() => {
    const api = apiRef.current;
    const active = api?.activePanel;
    if (!api || !active) {
      return;
    }
    if (returnToEditorOrigin(active.id)) {
      return;
    }
    api.removePanel(active);
    setPanels(panelsRef.current.filter((panel) => panel.id !== active.id));
    setActivePanel(null);
    scheduleSave();
  }, [
    returnToEditorOrigin,
    scheduleSave,
    setActivePanel,
    setPanels,
  ]);

  /** Opens the active pane in its own same-origin window for a second screen. */
  const detachActivePane = useCallback(() => {
    const api = apiRef.current;
    const active = api?.activePanel;
    if (!api || !active) {
      return;
    }
    void api
      .addPopoutGroup(active, {
        onDidOpen: (event) => {
          // Dockview opens the window on about:blank and then navigates it to
          // the popout page. Document-scoped registrations made now would be
          // discarded with that first document, so wait for the real page.
          event.window.addEventListener(
            "load",
            () => {
              const root = event.window.document.documentElement;
              const unregister = registerThemeRoot(root);
              const unregisterFont = registerCardFontRoot(root);
              const uninstallShortcuts = installCardFontScaleShortcuts(
                event.window,
              );
              // The Quick Find and Quick Add chords follow the pane into its
              // own window.
              const uninstallQuickFind = installQuickFindShortcut({
                ownerWindow: event.window,
                quickFindOpen: () => quickFindRef.current !== null,
                focusSearch: () => quickFindHandleRef.current?.focusSearch(),
                open: () => openQuickFind(event.window),
                browseActive: () => browseActiveInWindow(event.window),
              });
              const uninstallFastAdd = installFastAddShortcut({
                ownerWindow: event.window,
                fastAddOpen: () => fastAddOpenRef.current,
                focusQuestion: () => {
                  fastAddHandleRef.current?.focusQuestion();
                  event.window.focus();
                },
                open: () => openFastAdd(event.window),
              });
              event.window.addEventListener(
                "beforeunload",
                () => {
                  unregister();
                  unregisterFont();
                  uninstallShortcuts();
                  uninstallQuickFind();
                  uninstallFastAdd();
                  // A dialog portaled into this window cannot outlive it.
                  if (
                    fastAddContainerRef.current?.ownerDocument ===
                    event.window.document
                  ) {
                    closeFastAdd();
                  }
                },
                { once: true },
              );
              root.classList.add("popout-window");
            },
            { once: true },
          );
        },
      })
      .then((opened) => {
        if (!opened) {
          services.events.emit("status.hint", {
            text: "The browser blocked the detached window. Allow popups for this app.",
          });
        }
      });
  }, [
    browseActiveInWindow,
    closeFastAdd,
    openFastAdd,
    openQuickFind,
    services.events,
  ]);

  const focusPanel = useCallback(
    (panelId: string): boolean => {
      const panel = apiRef.current?.getPanel(panelId);
      if (!panel) {
        return false;
      }
      if (panel.api.location.type === "popout") {
        try {
          const win = panel.api.location.getWindow();
          // A layout can restore a popout whose window never opened, or the
          // user closed it; such a pane cannot be focused, so callers replace
          // it with a fresh pane in the grid.
          if (win.closed) {
            return false;
          }
          win.focus();
        } catch {
          return false;
        }
      }
      panel.api.setActive();
      setActivePanel(panelId);
      return true;
    },
    [setActivePanel],
  );

  /** Drop a panel that cannot be focused (a closed popout or a stale entry). */
  const discardPanel = useCallback(
    (panel: PanelInstance) => {
      const api = apiRef.current;
      const view = api?.getPanel(panel.id);
      if (api && view) {
        try {
          api.removePanel(view, { removeEmptyGroup: true });
        } catch {
          // The popout is already gone; the catalogue entry still needs pruning.
        }
      }
      setPanels(
        panelsRef.current.filter((candidate) => candidate.id !== panel.id),
      );
      if (activePanelRef.current === panel.id) {
        setActivePanel(null);
      }
    },
    [setActivePanel, setPanels],
  );

  /**
   * Opens the activity's companion panel from an explicit sidebar control.
   * An existing live panel of the same type is focused instead of duplicated;
   * splitting remains the intentional way to make a second instance.
   */
  const openPanelOfType = useCallback(
    (type: PanelType) => {
      const active = panelsRef.current.find(
        (panel) => panel.id === activePanelRef.current,
      );
      if (active?.type === type) {
        return;
      }
      const existing = panelsRef.current.find(
        (panel) =>
          panel.type === type && apiRef.current?.getPanel(panel.id) !== undefined,
      );
      if (existing) {
        focusPanel(existing.id);
        return;
      }
      addPanel(type);
    },
    [addPanel, focusPanel],
  );

  /**
   * Closes the pane that asked to be closed (the Notes editor's Close button)
   * and returns to the pane shown before it, restoring that pane in the same
   * group when opening another panel had replaced it.
   */
  const requestPaneClose = useCallback(
    (payload: { panelId: string }) => {
      if (returnToEditorOrigin(payload.panelId)) {
        return;
      }
      const api = apiRef.current;
      const panel = api?.getPanel(payload.panelId);
      if (!api || !panel) {
        return;
      }
      const history = paneHistoryRef.current;
      let closedIndex = history.index;
      while (
        closedIndex >= 0 &&
        history.entries[closedIndex]?.id !== payload.panelId
      ) {
        closedIndex -= 1;
      }
      if (closedIndex > 0) {
        const entries = history.entries.slice(0, closedIndex);
        const previous = entries[entries.length - 1];
        if (previous) {
          // Move the history first so the restored pane's activation is not
          // recorded as a new entry.
          paneHistoryRef.current = { entries, index: entries.length - 1 };
          const existing = api.getPanel(previous.id);
          if (existing) {
            existing.api.setActive();
          } else {
            // Fill the closed pane's group instead of the active one, so a
            // split layout keeps every other group untouched.
            api.addPanel({
              id: previous.id,
              component: previous.type,
              title: previous.title,
              params: { instance: previous },
              position: { referenceGroup: panel.group, direction: "within" },
            });
          }
          api.removePanel(panel);
          setPanels([
            ...panelsRef.current.filter(
              (item) => item.id !== payload.panelId && item.id !== previous.id,
            ),
            previous,
          ]);
          setActivePanel(previous.id);
          refreshPaneHistoryState();
          scheduleSave();
          return;
        }
      }
      // No previous pane: just close it and drop it from the history.
      const entries = history.entries.filter(
        (entry, index) => index !== closedIndex,
      );
      paneHistoryRef.current = entries.length
        ? {
            entries,
            index: Math.min(Math.max(closedIndex - 1, 0), entries.length - 1),
          }
        : { entries: [], index: -1 };
      api.removePanel(panel);
      setPanels(panelsRef.current.filter((item) => item.id !== payload.panelId));
      setActivePanel(null);
      refreshPaneHistoryState();
      scheduleSave();
    },
    [
      refreshPaneHistoryState,
      returnToEditorOrigin,
      scheduleSave,
      setActivePanel,
      setPanels,
    ],
  );

  useEffect(() => {
    return services.events.on("pane.closeRequested", requestPaneClose);
  }, [requestPaneClose, services.events]);

  useEffect(() => {
    return services.events.on("pane.openRequested", ({ type }) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === type,
      );
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel(type);
      }
    });
  }, [addPanel, focusPanel, services.events]);

  useEffect(() => {
    return services.events.on("palette.openRequested", () => {
      setPaletteOpen(true);
    });
  }, [services.events]);

  const selectActivity = useCallback(
    (next: ActivityId) => {
      const action = resolveActivityClick(
        activityRef.current,
        sidebarRef.current,
        next,
      );
      // Activity icons manage the contextual sidebar and otherwise never open,
      // focus, replace, or re-scope a middle pane. Exam is the one exception:
      // selecting it opens the Simulator window unless an Exam window is active.
      if (action.kind === "collapse") {
        setSidebarOpen(false);
        scheduleSave();
        return;
      }
      setActivity(action.activity);
      setSidebarOpen(true);
      if (action.activity === "exam") {
        const current = panelsRef.current.find(
          (panel) => panel.id === activePanelRef.current,
        );
        if (
          current?.type !== "revision-simulator" &&
          current?.type !== "revision-scheduler"
        ) {
          openPanelOfType("revision-simulator");
        }
      }
      scheduleSave();
    },
    [openPanelOfType, scheduleSave, setActivity, setSidebarOpen],
  );

  const beginSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      sidebarDragRef.current = {
        startX: event.clientX,
        startWidth: sidebarWidthRef.current,
      };
    },
    [],
  );

  const moveSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = sidebarDragRef.current;
      if (drag === null) {
        return;
      }
      setSidebarWidth(drag.startWidth + event.clientX - drag.startX);
    },
    [setSidebarWidth],
  );

  const endSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (sidebarDragRef.current === null) {
        return;
      }
      sidebarDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      scheduleSave();
    },
    [scheduleSave],
  );

  const keySidebarResize = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null;
      if (event.key === "ArrowLeft") {
        next = sidebarWidthRef.current - 16;
      } else if (event.key === "ArrowRight") {
        next = sidebarWidthRef.current + 16;
      } else if (event.key === "Home") {
        next = MIN_SIDEBAR_WIDTH;
      } else if (event.key === "End") {
        next = MAX_SIDEBAR_WIDTH;
      }
      if (next === null) {
        return;
      }
      event.preventDefault();
      setSidebarWidth(next);
      scheduleSave();
    },
    [scheduleSave, setSidebarWidth],
  );

  const beginSecondarySidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      secondarySidebarDragRef.current = {
        startX: event.clientX,
        startWidth: secondarySidebarWidthRef.current,
      };
    },
    [],
  );

  const moveSecondarySidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = secondarySidebarDragRef.current;
      if (drag === null) {
        return;
      }
      setSecondarySidebarWidth(
        drag.startWidth - (event.clientX - drag.startX),
      );
    },
    [setSecondarySidebarWidth],
  );

  const endSecondarySidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (secondarySidebarDragRef.current === null) {
        return;
      }
      secondarySidebarDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      scheduleSave();
    },
    [scheduleSave],
  );

  const keySecondarySidebarResize = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null;
      if (event.key === "ArrowLeft") {
        next = secondarySidebarWidthRef.current + 16;
      } else if (event.key === "ArrowRight") {
        next = secondarySidebarWidthRef.current - 16;
      } else if (event.key === "Home") {
        next = MIN_SECONDARY_SIDEBAR_WIDTH;
      } else if (event.key === "End") {
        next = MAX_SIDEBAR_WIDTH;
      }
      if (next === null) {
        return;
      }
      event.preventDefault();
      setSecondarySidebarWidth(next);
      scheduleSave();
    },
    [scheduleSave, setSecondarySidebarWidth],
  );

  const requestReview = useCallback(
    (presentation?: StudyPresentationMode) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "review",
      );
      if (existing) {
        if (presentation !== undefined) {
          handOffStudyPresentation(existing.id, presentation);
        }
        focusPanel(existing.id);
        return;
      }
      const id = addPanel("review");
      if (presentation !== undefined) {
        handOffStudyPresentation(id, presentation);
      }
    },
    [addPanel, focusPanel],
  );

  const requestReviewScope = useCallback(
    ({
      deckId,
      label,
      presentation,
    }: {
      deckId: string | null;
      label: string;
      presentation?: StudyPresentationMode;
    }) => {
      setReviewScope({ deckId, label });
      requestReview(presentation);
    },
    [requestReview],
  );

  // The active study panel's Focus/Theater mode, when it owns one. Ctrl+L
  // resumes from either Review or its Overview summary, so it must carry the
  // mode to the Review it opens or focuses.
  const activeStudyPresentation = useCallback(():
    | StudyPresentationMode
    | undefined => {
    const panelId = activePanelRef.current;
    if (panelId === null) {
      return undefined;
    }
    const mode = readStudyPresentationMode(panelId);
    return mode === "normal" ? undefined : mode;
  }, []);

  // Focus the mounted Review pane and, when it is comparing a past card,
  // return to the live card that the trail's right end leads back to.
  const focusLiveReview = useCallback(
    (presentation?: StudyPresentationMode) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "review",
      );
      requestReview(presentation);
      if (existing) {
        services.events.emit("review.returnToLiveRequested", {
          panelId: existing.id,
        });
      }
    },
    [requestReview, services.events],
  );

  // Ctrl/Cmd+L: resume the repetition already on screen, then a running set,
  // and only then start the last Overview scope. Paused sets stay in Session
  // History; this path never pauses a set. A presented summary hands its mode
  // to the Review it resumes.
  const startOrResumeReview = useCallback(async () => {
    if (
      panelsRef.current.some((panel) => panel.type === "review") &&
      isReviewLive()
    ) {
      focusLiveReview(activeStudyPresentation());
      return;
    }
    let active: SessionStateOut | null = null;
    try {
      active = await services.client.getActiveSession();
    } catch {
      active = null;
    }
    if (active !== null) {
      // load() prefers the active set; reload a mounted empty/finished pane.
      clearPendingAdHocReview();
      services.events.emit("review.queueChanged", {});
      focusLiveReview(activeStudyPresentation());
      return;
    }
    // A queue can appear while the active-session read is in flight.
    if (isReviewLive()) {
      focusLiveReview(activeStudyPresentation());
      return;
    }
    const overview = getOverviewScope();
    const deckLabel = await overviewDeckLabel(services.client, overview.deckId);
    // Resolving the label can await a deck read; a queue may have appeared.
    if (isReviewLive()) {
      focusLiveReview(activeStudyPresentation());
      return;
    }
    const target = reviewStartTarget(overview, deckLabel);
    const presentation = activeStudyPresentation();
    if (target.kind === "adHoc") {
      startAdHocReview(target.request, (request) =>
        services.events.emit(
          "review.adHocRequested",
          presentation === undefined
            ? request
            : { ...request, presentation },
        ),
      );
    } else {
      // The event both sets the module scope (for a panel that must mount) and
      // tells a mounted panel to clear the completion/ad-hoc state and reload.
      services.events.emit(
        "review.scopeRequested",
        presentation === undefined
          ? target.scope
          : { ...target.scope, presentation },
      );
    }
  }, [
    activeStudyPresentation,
    focusLiveReview,
    services.client,
    services.events,
  ]);

  useEffect(() => {
    startReviewRef.current = () => {
      void startOrResumeReview();
    };
  }, [startOrResumeReview]);

  useEffect(() => {
    return services.events.on("review.requested", () => {
      resetReviewScope();
      services.events.emit("review.scopeRequested", {
        deckId: null,
        label: "All decks",
      });
      requestReview();
    });
  }, [requestReview, services.events]);

  useEffect(() => {
    return services.events.on(
      "review.scopeRequested",
      requestReviewScope,
    );
  }, [requestReviewScope, services.events]);

  // Starting a session focuses Review: the central area shows one pane, so the
  // queue must replace the launcher rather than wait behind a tab.
  useEffect(() => {
    return services.events.on("session.started", () => requestReview());
  }, [requestReview, services.events]);

  // An ad-hoc review focuses Review without starting or resuming any session.
  useEffect(() => {
    return services.events.on(
      "review.adHocRequested",
      ({ presentation }) => requestReview(presentation),
    );
  }, [requestReview, services.events]);

  useEffect(() => {
    return services.events.on("status.hint", ({ text }) => setStatusHint(text));
  }, [services.events]);

  // Any panel can ask the shell for the shared read-only history dialog.
  useEffect(() => {
    return services.events.on(
      "reviewHistory.openRequested",
      (request) => setHistoryTarget(request),
    );
  }, [services.events]);

  // A panel can ask the assistant to open with a card or selection attached.
  useEffect(() => {
    return services.events.on("assistant.openRequested", () => {
      setSecondarySidebarOpen(true);
      scheduleSave();
    });
  }, [scheduleSave, services.events, setSecondarySidebarOpen]);

  // Browse can hand a selection to the assistant's bulk-job setup.
  useEffect(() => {
    return services.events.on("assistant.bulkRequested", () => {
      setSecondarySidebarOpen(true);
      scheduleSave();
    });
  }, [scheduleSave, services.events, setSecondarySidebarOpen]);

  const requestAssistantInbox = useCallback(
    (payload: { batchId: string | null }) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "assistant-inbox",
      );
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel("assistant-inbox", {
          kind: "assistant-inbox",
          batchId: payload.batchId,
        });
      }
    },
    [addPanel, focusPanel],
  );

  useEffect(() => {
    return services.events.on(
      "assistant.inboxRequested",
      requestAssistantInbox,
    );
  }, [requestAssistantInbox, services.events]);

  const requestRelatedNotes = useCallback(
    (payload: { noteId: string | null }) => {
      if (!payload.noteId) {
        return;
      }
      const existing = panelsRef.current.find(
        (panel) => panel.type === "related-notes",
      );
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel("related-notes", {
          kind: "related-notes",
          noteId: payload.noteId,
        });
      }
    },
    [addPanel, focusPanel],
  );

  useEffect(() => {
    return services.events.on(
      "retrieval.relatedRequested",
      requestRelatedNotes,
    );
  }, [requestRelatedNotes, services.events]);

  useEffect(() => {
    // A hint belongs to the dialog that showed it; switching panels clears it.
    setStatusHint(null);
  }, [activePanelId]);

  const openNotes = useCallback(() => {
    // A detached Notes pane is still the full editor; focusPanel raises its
    // popout window when it lives there. A stale catalogue entry (the pane is
    // no longer in Dockview) falls back to a fresh pane so the click always
    // opens an editor.
    editorReturnRef.current = null;
    const existing = panelsRef.current.find(
      (panel) => panel.type === "notes",
    );
    if (existing && focusPanel(existing.id)) {
      return;
    }
    if (existing) {
      discardPanel(existing);
    }
    addPanel("notes");
  }, [addPanel, discardPanel, focusPanel]);

  const openDocument = useCallback(
    (
      documentId: string,
      title: string,
      options?: { preview?: boolean },
    ) => {
      const preview = options?.preview === true;
      const existing = panelsRef.current.find(
        (panel) =>
          panel.type === "documents" &&
          panel.config.documentId === documentId,
      );
      if (existing) {
        if (focusPanel(existing.id)) {
          if (preview) {
            services.events.emit("documents.previewRequested", {
              documentId,
            });
          }
          return;
        }
        // A stale catalogue entry (the pane is no longer in Dockview) would
        // otherwise swallow the click; drop it and open a fresh pane.
        discardPanel(existing);
      }
      const instance = createPanelInstance("documents", {
        title: title.trim() || "Untitled document",
        config: preview
          ? { kind: "documents", documentId, preview: true }
          : { kind: "documents", documentId },
      });
      showPanelInstance(instance);
      recordPane(instance);
    },
    [discardPanel, focusPanel, recordPane, services.events, showPanelInstance],
  );

  const openDocumentForReading = useCallback(
    (documentId: string, title: string) => {
      openDocument(documentId, title, { preview: true });
    },
    [openDocument],
  );

  const createNewDocument = useCallback(() => {
    void services.client
      .createDocument({
        title: "",
        body: "",
        context: "",
        summary: "",
        comments: "",
        source: "",
        tags: [],
        folder_id: selectedDocumentFolderId,
      })
      .then((document) => {
        services.events.emit("documents.changed", {
          documentId: document.document_id,
        });
        openDocument(document.document_id, document.title);
      })
      .catch((caught: unknown) => {
        services.events.emit("status.hint", {
          text:
            caught instanceof Error
              ? caught.message
              : "Could not create the document.",
        });
      });
  }, [
    openDocument,
    selectedDocumentFolderId,
    services.client,
    services.events,
  ]);

  const openMedia = useCallback(() => {
    openPanelOfType("media");
  }, [openPanelOfType]);

  const requestNoteEdit = useCallback(
    (payload: { noteId: string }) => {
      // Edit note from Review is a round trip: remember the Review pane while
      // the editor is up, and closing the editor hands the workspace back.
      rememberEditorOrigin(
        panelsRef.current.find(
          (panel) => panel.id === activePanelRef.current,
        ),
      );
      const existing = panelsRef.current.find(
        (panel) => panel.type === "notes",
      );
      if (existing && focusPanel(existing.id)) {
        services.events.emit("note.edit", payload);
        return;
      }
      if (existing) {
        discardPanel(existing);
      }
      addPanel("notes", { kind: "notes", noteId: payload.noteId });
    },
    [addPanel, discardPanel, focusPanel, rememberEditorOrigin, services.events],
  );

  useEffect(() => {
    return services.events.on("note.editRequested", requestNoteEdit);
  }, [requestNoteEdit, services.events]);

  const requestNoteAdd = useCallback(
    (payload: { deckId: string | null; draftToken?: string | null }) => {
      editorReturnRef.current = null;
      const existing = panelsRef.current.find(
        (panel) => panel.type === "notes",
      );
      if (existing && focusPanel(existing.id)) {
        services.events.emit("note.add", payload);
        return;
      }
      if (existing) {
        discardPanel(existing);
      }
      addPanel("notes", {
        kind: "notes",
        deckId: payload.deckId,
        draftToken: payload.draftToken ?? null,
      });
    },
    [addPanel, discardPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on("note.addRequested", requestNoteAdd);
  }, [requestNoteAdd, services.events]);

  useEffect(() => {
    return services.events.on("deck.selected", ({ deckId }) => {
      if (deckId) {
        lastSelectedDeckRef.current = deckId;
      }
    });
  }, [services.events]);

  useEffect(() => {
    fastAddOpenRef.current = fastAddOpen;
  }, [fastAddOpen]);

  /**
   * The activity bar's + action: always the small Fast Add dialog, with the
   * active pane's deck as its starting deck when there is one.
   */
  const addNoteFromContext = useCallback(() => {
    openFastAdd();
  }, [openFastAdd]);

  /**
   * Opens a browser editor note in its own pane beside the browser (a split,
   * not a replacement), so the card editor leaves the browser area.
   */
  const detachEditor = useCallback(
    (payload: { noteId: string }) => {
      const api = apiRef.current;
      if (!api) {
        return;
      }
      const existing = panelsRef.current.find(
        (panel) =>
          panel.type === "notes" && panel.config.noteId === payload.noteId,
      );
      if (existing) {
        focusPanel(existing.id);
        return;
      }
      const instance = createPanelInstance("notes", {
        config: { kind: "notes", noteId: payload.noteId },
      });
      const active = api.activePanel;
      api.addPanel({
        id: instance.id,
        component: instance.type,
        title: instance.title,
        params: { instance },
        ...(active
          ? {
              position: {
                referencePanel: active.id,
                direction: "right" as const,
              },
            }
          : {}),
      });
      setPanels([...panelsRef.current, instance]);
      setActivePanel(instance.id);
      scheduleSave();
    },
    [focusPanel, scheduleSave, setActivePanel, setPanels],
  );

  useEffect(() => {
    return services.events.on("editor.detachRequested", detachEditor);
  }, [detachEditor, services.events]);

  const requestOverviewScope = useCallback(
    (payload: {
      deckId: string | null;
      query: string;
      label: string | null;
      remember?: boolean;
      presentation?: StudyPresentationMode;
    }) => {
      setOverviewScope(
        {
          deckId: payload.deckId,
          query: payload.query,
          label: payload.label,
        },
        { rememberPrevious: payload.remember === true },
      );
      const existing = panelsRef.current.find(
        (panel) => panel.type === "overview",
      );
      if (existing) {
        if (payload.presentation !== undefined) {
          handOffStudyPresentation(existing.id, payload.presentation);
        }
        focusPanel(existing.id);
      } else {
        const id = addPanel("overview");
        if (payload.presentation !== undefined) {
          handOffStudyPresentation(id, payload.presentation);
        }
      }
    },
    [addPanel, focusPanel],
  );

  useEffect(() => {
    return services.events.on("overview.scopeRequested", requestOverviewScope);
  }, [requestOverviewScope, services.events]);

  useEffect(() => {
    return services.events.on(
      "review.focusRequested",
      ({ presentation }) => requestReview(presentation),
    );
  }, [requestReview, services.events]);

  const requestBrowseSearch = useCallback(
    (intent: BrowseSearchIntent) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "browse",
      );
      if (existing) {
        focusPanel(existing.id);
        services.events.emit("browse.searchIntent", intent);
      } else {
        setPendingBrowseSearchIntent(intent);
        addPanel("browse");
      }
    },
    [addPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on("browse.searchRequested", requestBrowseSearch);
  }, [requestBrowseSearch, services.events]);

  const requestBrowseNotes = useCallback(
    (intent: BrowseNotesIntent) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "browse",
      );
      if (existing) {
        focusPanel(existing.id);
        services.events.emit("browse.notesIntent", intent);
      } else {
        setPendingBrowseNotesIntent(intent);
        addPanel("browse");
      }
    },
    [addPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on("browse.notesRequested", requestBrowseNotes);
  }, [requestBrowseNotes, services.events]);

  const requestSemanticIndex = useCallback(() => {
    const existing = panelsRef.current.find(
      (panel) => panel.type === "browse",
    );
    if (existing) {
      focusPanel(existing.id);
      services.events.emit("browse.semanticIndexIntent", {});
    } else {
      setPendingSemanticIndexIntent();
      addPanel("browse");
    }
  }, [addPanel, focusPanel, services.events]);

  useEffect(() => {
    return services.events.on(
      "browse.semanticIndexRequested",
      requestSemanticIndex,
    );
  }, [requestSemanticIndex, services.events]);

  const requestQuickSearch = useCallback(
    (intent: QuickSearchIntent) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "quick-search",
      );
      if (existing) {
        focusPanel(existing.id);
        services.events.emit("quickSearch.searchIntent", intent);
      } else {
        setPendingQuickSearchIntent(intent);
        addPanel("quick-search");
      }
    },
    [addPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on("quickSearch.requested", requestQuickSearch);
  }, [requestQuickSearch, services.events]);

  const requestDeckOptions = useCallback(
    (payload: { deckId: string }) => {
      const existing = panelsRef.current.find(
        (panel) =>
          panel.type === "deck-options" &&
          panel.config.deckId === payload.deckId,
      );
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel("deck-options", {
          kind: "deck-options",
          deckId: payload.deckId,
        });
      }
    },
    [addPanel, focusPanel],
  );

  useEffect(() => {
    return services.events.on("deck.optionsRequested", requestDeckOptions);
  }, [requestDeckOptions, services.events]);

  const requestReviewDeckOptions = useCallback(
    (payload: { deckId: string; panelId: string | null }) => {
      const requestedPanelId =
        payload.panelId ?? apiRef.current?.activePanel?.id ?? null;
      const panel = requestedPanelId
        ? apiRef.current?.getPanel(requestedPanelId)
        : undefined;
      if (!panel || !requestedPanelId) {
        return;
      }
      const previous = reviewDeckOptionsRef.current;
      if (
        previous?.reviewPanelId === requestedPanelId &&
        previous.deckId === payload.deckId
      ) {
        return;
      }
      if (previous) {
        // Another reviewer was paused for its own floating window; close that
        // repetition before replacing the window for another pane. Replacing
        // the deck for the same pane keeps it paused.
        if (previous.reviewPanelId !== requestedPanelId) {
          services.events.emit("review.repetitionRestartRequested", {
            panelId: previous.reviewPanelId,
          });
        }
      }
      setReviewDeckOptions({
        deckId: payload.deckId,
        reviewPanelId: requestedPanelId,
        instance: createPanelInstance("deck-options", {
          config: { kind: "deck-options", deckId: payload.deckId },
        }),
        // Resolve the owning document so a detached Review pane keeps its
        // floating window in that popout.
        container: panel.api.getWindow().document.body,
      });
    },
    [services.events, setReviewDeckOptions],
  );

  useEffect(() => {
    return services.events.on(
      "deck.optionsWindowRequested",
      requestReviewDeckOptions,
    );
  }, [requestReviewDeckOptions, services.events]);

  const closeReviewDeckOptions = useCallback(() => {
    const current = reviewDeckOptionsRef.current;
    if (!current) {
      return;
    }
    setReviewDeckOptions(null);
    const panel = apiRef.current?.getPanel(current.reviewPanelId);
    if (!panel) {
      return;
    }
    focusPanel(current.reviewPanelId);
    panel.api.getWindow().focus();
    services.events.emit("review.repetitionRestartRequested", {
      panelId: current.reviewPanelId,
    });
    services.events.emit("review.deckOptionsClosed", {
      panelId: current.reviewPanelId,
    });
  }, [focusPanel, services.events, setReviewDeckOptions]);

  /** Drop the overlay when the Review pane it belongs to is removed. */
  const dismissReviewDeckOptions = useCallback(
    (panelId: string) => {
      if (reviewDeckOptionsRef.current?.reviewPanelId === panelId) {
        setReviewDeckOptions(null);
      }
    },
    [setReviewDeckOptions],
  );

  const requestDeckSummary = useCallback(
    (payload: { deckId: string }) => {
      const existing = panelsRef.current.find(
        (panel) =>
          panel.type === "deck-summary" &&
          panel.config.deckId === payload.deckId,
      );
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel("deck-summary", {
          kind: "deck-summary",
          deckId: payload.deckId,
        });
      }
    },
    [addPanel, focusPanel],
  );

  useEffect(() => {
    return services.events.on("deck.summaryRequested", requestDeckSummary);
  }, [requestDeckSummary, services.events]);

  const requestTransferImport = useCallback(
    (payload: { deckId?: string | null }) => {
      const deckId = payload.deckId ?? null;
      const existing = panelsRef.current.find(
        (panel) => panel.type === "transfer",
      );
      if (existing) {
        focusPanel(existing.id);
        services.events.emit("transfer.importIntent", { deckId });
      } else if (deckId) {
        addPanel("transfer", { kind: "transfer", deckId });
      } else {
        addPanel("transfer");
      }
    },
    [addPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on(
      "transfer.importRequested",
      requestTransferImport,
    );
  }, [requestTransferImport, services.events]);

  const requestTransferExport = useCallback(
    (intent: TransferExportIntent) => {
      const existing = panelsRef.current.find(
        (panel) => panel.type === "transfer",
      );
      if (existing) {
        focusPanel(existing.id);
        services.events.emit("transfer.exportIntent", intent);
      } else {
        setPendingExportIntent(intent);
        addPanel("transfer", { kind: "transfer" });
      }
    },
    [addPanel, focusPanel, services.events],
  );

  useEffect(() => {
    return services.events.on(
      "transfer.exportRequested",
      requestTransferExport,
    );
  }, [requestTransferExport, services.events]);

  const resetLayout = useCallback(() => {
    const api = apiRef.current;
    if (!api) {
      return;
    }
    editorReturnRef.current = null;
    api.clear();
    closeQuickFind();
    const next = defaultLayout();
    setPanels(next.panels);
    setActivePanel(next.activePanelId);
    setActivity(next.shell.activity);
    setSidebarOpen(next.shell.sidebarOpen);
    setSidebarWidth(next.shell.sidebarWidth);
    setSecondarySidebarOpen(next.shell.secondarySidebarOpen);
    setSecondarySidebarWidth(next.shell.secondarySidebarWidth);
    setDeckColumns(next.shell.deckColumns);
    for (const panel of next.panels) {
      api.addPanel({
        id: panel.id,
        component: panel.type,
        title: panel.title,
        params: { instance: panel },
      });
    }
    const restoredPanel = next.panels.find(
      (panel) => panel.id === next.activePanelId,
    );
    paneHistoryRef.current = restoredPanel
      ? { entries: [restoredPanel], index: 0 }
      : { entries: [], index: -1 };
    refreshPaneHistoryState();
    scheduleSave();
  }, [
    closeQuickFind,
    refreshPaneHistoryState,
    scheduleSave,
    setActivity,
    setDeckColumns,
    setPanels,
    setSecondarySidebarOpen,
    setSecondarySidebarWidth,
    setSidebarOpen,
    setSidebarWidth,
  ]);

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      apiRef.current = event.api;
      const initial = migrateLayout(loadLayout()) ?? defaultLayout();
      setPanels(initial.panels);
      setActivePanel(initial.activePanelId);
      setActivity(initial.shell.activity);
      setSidebarOpen(initial.shell.sidebarOpen);
      setSidebarWidth(initial.shell.sidebarWidth);
      setSecondarySidebarOpen(initial.shell.secondarySidebarOpen);
      setSecondarySidebarWidth(initial.shell.secondarySidebarWidth);
      setDeckColumns(initial.shell.deckColumns);

      let restored = false;
      if (initial.dockview) {
        try {
          event.api.fromJSON(initial.dockview as Parameters<typeof event.api.fromJSON>[0]);
          restored = true;
        } catch {
          restored = false;
        }
      }
      if (!restored) {
        for (const panel of initial.panels) {
          event.api.addPanel({
            id: panel.id,
            component: panel.type,
            title: panel.title,
            params: { instance: panel },
          });
        }
      }

      event.api.onDidActivePanelChange((change) => {
        setActivePanel(change.panel?.id ?? null);
        const instance = panelsRef.current.find(
          (panel) => panel.id === change.panel?.id,
        );
        if (instance) {
          recordPane(instance);
        }
        refreshPaneHistoryState();
      });
      for (const group of event.api.groups) {
        for (const panel of group.panels) {
          panelLocationsRef.current.set(panel.id, panel.api.location.type);
        }
      }
      event.api.onDidAddPanel((panel) => {
        panelLocationsRef.current.set(panel.id, panel.api.location.type);
      });
      event.api.onDidRemovePanel((panel) => {
        panelLocationsRef.current.delete(panel.id);
        // Opening the Notes editor from Review removes the Review pane for the
        // round trip; the app-session trail survives either way.
        if (panel.id !== editorReturnRef.current?.id) {
          clearReviewEditorReturn(panel.id);
        }
        dismissReviewDeckOptions(panel.id);
        setPanels(panelsRef.current.filter((candidate) => candidate.id !== panel.id));
        scheduleSave();
        refreshPaneHistoryState();
        scheduleQuickFindRestore(panel.id);
      });
      // Closing a detached editor window re-homes its pane into the grid.
      // When that editor came from Review, treat the close as closing the
      // editor: hand the workspace back to the review card.
      event.api.onDidMovePanel((move) => {
        const previous = panelLocationsRef.current.get(move.panel.id);
        const current = move.panel.api.location.type;
        panelLocationsRef.current.set(move.panel.id, current);
        // Dockview moves the pane's DOM into (or out of) the popout window;
        // tell it once the move settles so it rebinds document-scoped listeners.
        window.setTimeout(() => {
          services.events.emit("pane.moved", { panelId: move.panel.id });
        }, 0);
        if (previous !== "popout" || current === "popout") {
          return;
        }
        const instance = panelsRef.current.find(
          (panel) => panel.id === move.panel.id,
        );
        if (instance?.type !== "notes" || !editorReturnRef.current) {
          return;
        }
        // Dockview finishes re-homing in this event; remove the editor and
        // restore Review once the move has settled.
        window.setTimeout(() => {
          returnToEditorOrigin(instance.id);
        }, 0);
      });
      event.api.onDidLayoutChange(() => scheduleSave());

      // Seed the history with the pane the layout restored so Back has a base.
      const initialPanel = initial.panels.find(
        (panel) => panel.id === initial.activePanelId,
      );
      if (initialPanel) {
        paneHistoryRef.current = { entries: [initialPanel], index: 0 };
        refreshPaneHistoryState();
      }
      setLayoutReady(true);
    },
    [
      dismissReviewDeckOptions,
      recordPane,
      refreshPaneHistoryState,
      returnToEditorOrigin,
      scheduleQuickFindRestore,
      scheduleSave,
      setActivity,
      setDeckColumns,
      setPanels,
      setSecondarySidebarOpen,
      setSecondarySidebarWidth,
      setSidebarOpen,
      setSidebarWidth,
    ],
  );

  const activePanel = panels.find((panel) => panel.id === activePanelId);

  const commands = useMemo<WorkbenchCommand[]>(
    () => [
      {
        id: "note.fastAdd",
        label: "Add note (Fast Add)",
        group: "Notes",
        run: openFastAdd,
      },
      {
        id: "panel.add.welcome",
        label: "Open Welcome panel",
        group: "Panels",
        run: () => openPanelOfType("welcome"),
      },
      {
        id: "panel.add.notes",
        label: "Add Notes panel",
        group: "Panels",
        run: () => addPanel("notes"),
      },
      {
        id: "documents.new",
        label: "New document",
        group: "Documents",
        run: createNewDocument,
      },
      {
        id: "documents.open",
        label: "Open document…",
        group: "Documents",
        run: () => setDocumentsPickerOpen(true),
      },
      {
        id: "documents.read",
        label: "Read documents",
        group: "Documents",
        run: () => openPanelOfType("documents-read"),
      },
      {
        id: "documents.browser",
        label: "Document browser",
        group: "Documents",
        run: () => openPanelOfType("documents-browser"),
      },
      {
        id: "panel.add.browser",
        label: "Open Start Session panel",
        group: "Panels",
        run: () => openPanelOfType("browser"),
      },
      {
        id: "panel.add.browse",
        label: "Open Browse panel",
        group: "Panels",
        run: () => openPanelOfType("browse"),
      },
      {
        id: "panel.add.review",
        label: "Open Review panel",
        group: "Panels",
        run: () => openPanelOfType("review"),
      },
      {
        id: "review.start",
        label: "Start or resume review",
        group: "Review",
        run: () => {
          void startOrResumeReview();
        },
      },
      {
        id: "panel.add.history",
        label: "Open Session History panel",
        group: "Panels",
        run: () => openPanelOfType("history"),
      },
      {
        id: "panel.add.statistics",
        label: "Open Statistics panel",
        group: "Panels",
        run: () => openPanelOfType("statistics"),
      },
      {
        id: "panel.add.graphics-statistics",
        label: "Open Graphics Statistics panel",
        group: "Panels",
        run: () => openPanelOfType("graphics-statistics"),
      },
      {
        id: "panel.add.fsrs-stats",
        label: "Open FSRS Stats panel",
        group: "Panels",
        run: () => openPanelOfType("fsrs-stats"),
      },
      {
        id: "panel.add.overview",
        label: "Open Overview panel",
        group: "Panels",
        run: () => openPanelOfType("overview"),
      },
      {
        id: "panel.add.settings",
        label: "Open Settings panel",
        group: "Panels",
        run: () => openPanelOfType("settings"),
      },
      {
        id: "panel.add.weighted",
        label: "Open Weighted Review panel",
        group: "Panels",
        run: () => openPanelOfType("weighted"),
      },
      {
        id: "panel.add.simulation",
        label: "Open Simulation panel",
        group: "Panels",
        run: () => openPanelOfType("simulation"),
      },
      {
        id: "panel.add.revision-simulator",
        label: "Open Revision Simulator panel",
        group: "Panels",
        run: () => openPanelOfType("revision-simulator"),
      },
      {
        id: "panel.add.revision-scheduler",
        label: "Open Revision Scheduler panel",
        group: "Panels",
        run: () => openPanelOfType("revision-scheduler"),
      },
      {
        id: "panel.add.transfer",
        label: "Open Import / Export panel",
        group: "Panels",
        run: () => openPanelOfType("transfer"),
      },
      {
        id: "panel.add.note-types",
        label: "Open Note Types panel",
        group: "Panels",
        run: () => openPanelOfType("note-types"),
      },
      {
        id: "panel.add.quick-search",
        label: "Open Quick Search panel",
        group: "Panels",
        run: () => requestQuickSearch({ focusSearch: true }),
      },
      {
        id: "panel.add.media",
        label: "Open Media Library panel",
        group: "Panels",
        run: () => openPanelOfType("media"),
      },
      {
        id: "panel.add.recycle-bin",
        label: "Open Recycle Bin panel",
        group: "Panels",
        run: () => openPanelOfType("recycle-bin"),
      },
      ...panels.map((panel) => ({
        id: `panel.focus.${panel.id}`,
        label: `Focus ${panel.title}`,
        group: "Panels",
        run: () => focusPanel(panel.id),
      })),
      {
        id: "workspace.toggleSidebar",
        label: "Toggle sidebar",
        group: "Workspace",
        run: () => {
          setSidebarOpen(!sidebarRef.current);
          scheduleSave();
        },
      },
      {
        id: "workspace.toggleSecondarySidebar",
        label: "Toggle secondary sidebar",
        group: "Workspace",
        run: () => {
          setSecondarySidebarOpen(!secondarySidebarRef.current);
          scheduleSave();
        },
      },
      {
        id: "workspace.splitVertical",
        label: "Split pane vertically",
        group: "Workspace",
        run: () => splitPanel("right"),
      },
      {
        id: "workspace.splitHorizontal",
        label: "Split pane horizontally",
        group: "Workspace",
        run: () => splitPanel("below"),
      },
      {
        id: "workspace.detachPane",
        label: "Detach pane to a window",
        group: "Workspace",
        run: detachActivePane,
      },
      {
        id: "workspace.closePane",
        label: "Close pane",
        group: "Workspace",
        run: closeActivePane,
      },
      {
        id: "workspace.reset",
        label: "Reset layout",
        group: "Workspace",
        run: resetLayout,
      },
      ...(activePanel?.type === "review"
        ? [
            {
              id: "review.presentation.focus",
              label: "Review: Focus mode",
              group: "Review",
              run: () =>
                services.events.emit("review.presentationRequested", {
                  panelId: activePanel.id,
                  mode: "focus",
                }),
            },
            {
              id: "review.presentation.theater",
              label: "Review: Theater mode",
              group: "Review",
              run: () =>
                services.events.emit("review.presentationRequested", {
                  panelId: activePanel.id,
                  mode: "theater",
                }),
            },
            {
              id: "review.presentation.exit",
              label: "Review: Exit focus/theater",
              group: "Review",
              run: () =>
                services.events.emit("review.presentationRequested", {
                  panelId: activePanel.id,
                  mode: "normal",
                }),
            },
          ]
        : []),
      ...(services.profilesManaged && user?.is_local
        ? [
            {
              id: "profile.switch",
              label: "Switch profile…",
              group: "Profile",
              run: () => openProfilePicker(false),
            },
            {
              id: "profile.create",
              label: "Create profile…",
              group: "Profile",
              run: () => openProfilePicker(true),
            },
            {
              id: "profile.manage",
              label: "Manage profiles…",
              group: "Profile",
              run: () => openPanelOfType("profiles"),
            },
          ]
        : []),
      ...(user && onSignOut
        ? [
            {
              id: "account.signOut",
              label: "Sign out",
              group: "Account",
              run: onSignOut,
            },
          ]
        : []),
    ],
    [
      activePanel,
      addPanel,
      closeActivePane,
      createNewDocument,
      detachActivePane,
      focusPanel,
      openFastAdd,
      openPanelOfType,
      openProfilePicker,
      panels,
      requestQuickSearch,
      resetLayout,
      scheduleSave,
      services.events,
      services.profilesManaged,
      setSecondarySidebarOpen,
      setSidebarOpen,
      splitPanel,
      startOrResumeReview,
      user,
      onSignOut,
    ],
  );

  const activeTitle = activePanel?.title ?? "Welcome";
  const libraryLabel = user?.is_local
    ? profileDisplayName
      ? `Local library · ${profileDisplayName}`
      : "Local library"
    : user
      ? "Hosted library"
      : "Local library";

  return (
    <div
      className={styles.shell}
      data-workbench-ready={layoutReady ? "true" : "false"}
    >
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <span className={styles.brand}>Kuremo</span>
          <span className={styles.subtitle}>{libraryLabel}</span>
        </div>
        <div className={styles.headerCenter}>
          <button
            className={styles.commandButton}
            type="button"
            onClick={() => setPaletteOpen(true)}
          >
            Commands <kbd>Ctrl K</kbd>
          </button>
        </div>
        <div className={styles.headerRight}>
        {user && !user.is_local ? (
          <span className={styles.account}>{user.display_name}</span>
        ) : null}
        {onSignOut ? (
          <button
            className={styles.commandButton}
            type="button"
            onClick={onSignOut}
          >
            Sign out
          </button>
        ) : null}
        <div className={styles.iconGroup} role="group" aria-label="Workspace controls">
          <HeaderIcon
            label="Notifications (coming soon)"
            path="M12 4a5 5 0 0 0-5 5v3l-2 3h14l-2-3V9a5 5 0 0 0-5-5Zm0 16a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2Z"
            disabled
          />
          <HeaderIcon
            label="Help (coming soon)"
            path="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 12h.01M9.5 9a2.5 2.5 0 0 1 4.5 1.5c0 1.5-2 1.5-2 3"
            disabled
          />
          <HeaderIcon
            label="Previous pane"
            path="M15 6l-6 6 6 6"
            disabled={!paneNav.back}
            onClick={() => navigatePane(-1)}
          />
          <HeaderIcon
            label="Next pane"
            path="M9 6l6 6-6 6"
            disabled={!paneNav.forward}
            onClick={() => navigatePane(1)}
          />
          <HeaderIcon
            label="Toggle primary sidebar"
            path="M4 5h16v14H4V5Zm4 0v14"
            pressed={sidebarOpen}
            onClick={() => {
              setSidebarOpen(!sidebarRef.current);
              scheduleSave();
            }}
          />
          <HeaderIcon
            label="Toggle secondary sidebar"
            path="M4 5h16v14H4V5Zm12 0v14"
            pressed={secondarySidebarOpen}
            onClick={() => {
              setSecondarySidebarOpen(!secondarySidebarRef.current);
              scheduleSave();
            }}
          />
        </div>
        </div>
      </header>
      <ExternalBackupBanner />
      <div className={styles.body}>
        <ActivityBar
          active={activity}
          sidebarOpen={sidebarOpen}
          notesActive={activePanel?.type === "notes"}
          mediaActive={activePanel?.type === "media"}
          onSelect={selectActivity}
          onAddNote={addNoteFromContext}
          onOpenNotes={openNotes}
          onOpenMedia={openMedia}
          onResetLayout={resetLayout}
        />
        <ContextualSidebar
          activity={activity}
          activePanelType={activePanel?.type ?? null}
          width={sidebarWidth}
          hidden={!sidebarOpen}
          deckColumns={deckColumns}
          onDeckColumnsChange={setDeckColumns}
          onOpenPanel={openPanelOfType}
          onOpenPalette={() => setPaletteOpen(true)}
          selectedDocumentFolderId={selectedDocumentFolderId}
          onSelectDocumentFolder={setSelectedDocumentFolderId}
          onOpenDocument={openDocumentForReading}
          onCreateDocument={createNewDocument}
          onOpenDocuments={() => setDocumentsPickerOpen(true)}
        />
        {sidebarOpen ? (
          <div
            className={styles.sidebarResizer}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize primary sidebar"
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            aria-valuenow={sidebarWidth}
            tabIndex={0}
            data-testid="sidebar-resizer"
            onPointerDown={beginSidebarResize}
            onPointerMove={moveSidebarResize}
            onPointerUp={endSidebarResize}
            onPointerCancel={endSidebarResize}
            onKeyDown={keySidebarResize}
          />
        ) : null}
        <div className={styles.dock}>
          <div className={styles.dockHost}>
            <DockviewReact
              components={dockviewComponents}
              onReady={onReady}
              className="dockview-theme-dark"
            />
          </div>
        </div>
        {secondarySidebarOpen ? (
          <div
            className={styles.sidebarResizer}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize secondary sidebar"
            aria-valuemin={MIN_SECONDARY_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            aria-valuenow={secondarySidebarWidth}
            tabIndex={0}
            data-testid="secondary-sidebar-resizer"
            onPointerDown={beginSecondarySidebarResize}
            onPointerMove={moveSecondarySidebarResize}
            onPointerUp={endSecondarySidebarResize}
            onPointerCancel={endSecondarySidebarResize}
            onKeyDown={keySecondarySidebarResize}
          />
        ) : null}
        <SecondarySidebar
          hidden={!secondarySidebarOpen}
          width={secondarySidebarWidth}
        />
      </div>
      <StatusBar
        activeTitle={activeTitle}
        hint={statusHint}
        libraryLabel={libraryLabel}
        chip={
          semanticIndex.state.chip
            ? {
                ...semanticIndex.state.chip,
                title: "Manage the semantic index",
                onClick: requestSemanticIndex,
              }
            : null
        }
      />
      {paletteOpen ? (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      ) : null}
      {documentsPickerOpen ? (
        <DocumentsPickerDialog
          client={services.client}
          onChoose={(documentId, title) => {
            setDocumentsPickerOpen(false);
            openDocument(documentId, title);
          }}
          onClose={() => setDocumentsPickerOpen(false)}
        />
      ) : null}
      {historyTarget ? (
        <ReviewHistoryDialog
          cardId={historyTarget.cardId}
          cardLabel={historyTarget.cardLabel}
          source={historyTarget.source}
          panelId={historyTarget.panelId}
          onClose={() => setHistoryTarget(null)}
        />
      ) : null}
      {reviewDeckOptions ? (
        <FloatingWindow
          title="Deck options"
          ariaLabel="Deck options window"
          closeLabel="Close deck options window"
          resizeLabel="Resize deck options window"
          container={reviewDeckOptions.container}
          modal
          preferredWidth={920}
          preferredHeight={720}
          minWidth={520}
          minHeight={420}
          testId="deck-options-window"
          onClose={closeReviewDeckOptions}
        >
          <DeckOptionsPanelComponent instance={reviewDeckOptions.instance} />
        </FloatingWindow>
      ) : null}
      {quickFind ? (
        <QuickFindWindow
          ref={quickFindHandleRef}
          services={services}
          container={quickFind.container}
          targetReviewPanelId={quickFind.targetReviewPanelId}
          restore={quickFind.restore}
          onEditRequest={requestQuickFindEdit}
          onClose={closeQuickFind}
        />
      ) : null}
      <FastAddDialog
        key={user?.user_id ?? "anonymous"}
        ref={fastAddHandleRef}
        open={fastAddOpen}
        client={services.client}
        events={fastAddEvents}
        userId={user?.user_id ?? "anonymous"}
        initialDeckId={fastAddDeckId}
        selection={fastAddSelection}
        container={fastAddContainer}
        onClose={closeFastAdd}
        onOpenEditor={(seed) => {
          closeFastAdd();
          if (!seed) {
            openNotes();
            return;
          }
          const draftToken = primeNoteEditorCompose(seed);
          requestNoteAdd({ deckId: seed.deckId, draftToken });
        }}
      />
      {profilePickerOpen ? (
        <ProfilePicker
          platform={services.platform}
          mode="modal"
          initialCreate={profilePickerCreate}
          onClose={() => setProfilePickerOpen(false)}
          onSwitch={switchProfile}
        />
      ) : null}
    </div>
  );
}
