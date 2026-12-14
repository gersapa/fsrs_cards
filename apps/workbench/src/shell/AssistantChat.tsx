import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { AssistantMarkdown } from "./AssistantMarkdown";
import { ContextMenu } from "./ContextMenu";
import { quickNoteSelectionFrom } from "./fastAdd/selectionCapture";
import { NumberInput } from "./NumberInput";
import styles from "./AssistantChat.module.css";
import {
  contextSummary,
  formatNoteSnapshot,
  type AssistantContext,
} from "./assistantContext";
import { getEditingNoteSubject } from "./editingNoteScope";
import { HelpButton } from "./HelpButton";
import { useServices } from "./PanelServicesContext";
import { getReviewCardSubject } from "./reviewCardScope";

import {
  ArchiveIcon,
  ArrowUpIcon,
  CameraIcon,
  CloseIcon,
  CopyIcon,
  EllipsisIcon,
  FolderIcon,
  InboxIcon,
  LockIcon,
  MenuIcon,
  MicIcon,
  NewChatIcon,
  PaperclipIcon,
  PencilIcon,
  PersonIcon,
  PhotoIcon,
  PinIcon,
  PluginsIcon,
  PlusIcon,
  SearchIcon,
  ShareIcon,
  SpeakerIcon,
  ThumbsDownIcon,
  TrashIcon,
  VoiceIcon,
} from "./AssistantIcons";
import {
  BULK_BATCH_DEFAULT,
  BULK_BATCH_MAX,
  BULK_BATCH_MIN,
  BULK_SELECTION_MAX,
  bulkJobProgress,
  clampBulkBatchSize,
  createBulkJob,
  estimateBulkBatches,
  loadBulkJob,
  nextBulkSlice,
  saveBulkJob,
  type BulkJob,
  type BulkJobScope,
} from "./bulkJob";
import {
  ASSISTANT_FONT_SIZE_MAX,
  ASSISTANT_FONT_SIZE_MIN,
  ASSISTANT_FONT_SIZE_STEP,
  ASSISTANT_PROVIDERS,
  MAX_ATTACHMENT_CHARS,
  assistantErrorMessage,
  assistantProviderLabel,
  askAssistant,
  buildBulkTagPrompt,
  buildTurnContent,
  withoutLibraryContext,
  clampAssistantFontSize,
  clearAssistantApiKey,
  createConversation,
  deriveConversationTitle,
  filterConversations,
  isAssistantModel,
  loadActiveConversationId,
  loadAssistantApiKey,
  loadAssistantFontSize,
  loadAssistantLibraryRead,
  loadAssistantMode,
  loadAssistantModel,
  loadAssistantPropose,
  loadAssistantProvenance,
  loadAssistantProvider,
  loadConversations,
  maskApiKey,
  providerModels,
  saveActiveConversationId,
  saveAssistantApiKey,
  saveAssistantFontSize,
  saveAssistantLibraryRead,
  saveAssistantMode,
  saveAssistantModel,
  saveAssistantPropose,
  saveAssistantProvenance,
  saveAssistantProvider,
  saveConversations,
  sortConversations,
  type AssistantAttachment,
  type AssistantConversation,
  type AssistantMode,
  type AssistantDeckProposalRequest,
  type AssistantLibraryReader,
  type AssistantMoveProposalRequest,
  type AssistantProposalRequest,
  type AssistantProvider,
  type AssistantTagProposalRequest,
  type AssistantUpdateProposalRequest,
  type ChatTurn,
} from "./assistant";

const TEXT_FILE_EXTENSIONS =
  /\.(md|markdown|txt|csv|tsv|json|log|ya?ml)$/i;
const PAGE_SIZE = 8;
const MAX_PENDING_FILES = 5;

function newAttachmentId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `file-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }
}

function newProposalRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `proposal-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }
}

function selectionScope(
  context: AssistantContext | null,
): { note_ids: string[]; query: string } {
  return context?.kind === "browse_selection"
    ? { note_ids: context.noteIds, query: context.query }
    : { note_ids: [], query: "" };
}

/**
 * The selection a proposal must stay inside, or undefined when the turn has no
 * Browse scope. A review card is not a selection, so it carries no scope.
 */
function optionalSelectionScope(
  context: AssistantContext | null,
): { note_ids: string[]; query: string } | undefined {
  if (context?.kind !== "browse_selection") {
    return undefined;
  }
  const scope = selectionScope(context);
  return scope.note_ids.length > 0 || scope.query !== "" ? scope : undefined;
}

function isTextFile(file: File): boolean {
  return (
    file.type.startsWith("text/") || TEXT_FILE_EXTENSIONS.test(file.name)
  );
}

export function AssistantChat() {
  const { client, events } = useServices();
  const [initial] = useState(() => {
    const stored = loadConversations();
    const storedActiveId = loadActiveConversationId();
    const active =
      stored.find((conversation) => conversation.id === storedActiveId) ??
      stored.find((conversation) => !conversation.archived) ??
      createConversation();
    const conversations = stored.some(
      (conversation) => conversation.id === active.id,
    )
      ? stored
      : [active, ...stored];
    return { conversations, activeId: active.id };
  });

  const [conversations, setConversations] = useState<AssistantConversation[]>(
    initial.conversations,
  );
  const [activeId, setActiveId] = useState(initial.activeId);
  const [mode, setMode] = useState<AssistantMode>(() => loadAssistantMode());
  const [fontSize, setFontSize] = useState<number>(() => loadAssistantFontSize());
  const [provider, setProvider] = useState<AssistantProvider>(() =>
    loadAssistantProvider(),
  );
  const [defaultModel, setDefaultModel] = useState<string>(() =>
    loadAssistantModel(loadAssistantProvider()),
  );
  const [apiKey, setApiKey] = useState<string | null>(() =>
    loadAssistantApiKey(loadAssistantProvider()),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dialogProvider, setDialogProvider] = useState<AssistantProvider>(() =>
    loadAssistantProvider(),
  );
  const [dialogModel, setDialogModel] = useState<string>(() =>
    loadAssistantModel(loadAssistantProvider()),
  );
  const [dialogSavedKey, setDialogSavedKey] = useState<string | null>(null);
  const [dialogLibraryRead, setDialogLibraryRead] = useState(false);
  const [dialogPropose, setDialogPropose] = useState(false);
  const [dialogProvenance, setDialogProvenance] = useState(true);
  const [consentPending, setConsentPending] = useState(false);
  const [proposeConsentPending, setProposeConsentPending] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [expanded, setExpanded] = useState(false);

  const [messagesEndKey, setMessagesEndKey] = useState(0);
  const [input, setInput] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<
    AssistantAttachment[]
  >([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingContext, setPendingContext] = useState<AssistantContext | null>(
    null,
  );
  const [contextNotice, setContextNotice] = useState<string | null>(null);
  const [bulkScope, setBulkScope] = useState<BulkJobScope | null>(null);
  const [bulkInstruction, setBulkInstruction] = useState("");
  const [bulkBatchSize, setBulkBatchSize] = useState(BULK_BATCH_DEFAULT);
  const [bulkJob, setBulkJob] = useState<BulkJob | null>(() => loadBulkJob());
  const [bulkPreparing, setBulkPreparing] = useState(false);

  const [attachOpen, setAttachOpen] = useState(false);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [rowConfirmDelete, setRowConfirmDelete] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const listRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);
  const attachWrapRef = useRef<HTMLDivElement | null>(null);
  const conversationMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const jobRef = useRef<BulkJob | null>(bulkJob);
  const jobRunRef = useRef(0);
  const jobMountedRef = useRef(true);

  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0];

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveActiveConversationId(activeId);
  }, [activeId]);

  useEffect(() => {
    saveAssistantMode(mode);
  }, [mode]);

  useEffect(() => {
    saveAssistantFontSize(fontSize);
  }, [fontSize]);

  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messagesEndKey, sending, activeId, mode]);

  useEffect(() => {
    if (!attachOpen && !conversationMenuOpen && rowMenuId === null) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        attachOpen &&
        !attachWrapRef.current?.contains(target)
      ) {
        setAttachOpen(false);
      }
      if (
        conversationMenuOpen &&
        !conversationMenuRef.current?.contains(target)
      ) {
        setConversationMenuOpen(false);
        setConfirmDelete(false);
        setShowFiles(false);
      }
      if (rowMenuId !== null && !rowMenuRef.current?.contains(target)) {
        setRowMenuId(null);
        setRowConfirmDelete(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [attachOpen, conversationMenuOpen, rowMenuId]);

  useEffect(() => {
    if (drawerOpen && !searchOpen) {
      drawerRef.current?.focus();
    }
  }, [drawerOpen, searchOpen]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
      }
      setAttachOpen(false);
      setConversationMenuOpen(false);
      setConfirmDelete(false);
      setShowFiles(false);
      setRowMenuId(null);
      setRowConfirmDelete(false);
      setRenamingId(null);
      setRenameDraft("");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  // A review or browse action asks the assistant to open with context. The
  // event carries IDs only; the note content is fetched at send time.
  useEffect(() => {
    return events.on("assistant.openRequested", ({ prompt, context }) => {
      setMode("chat");
      setError(null);
      const allowed = loadAssistantLibraryRead(provider);
      if (context && !allowed) {
        setPendingContext(null);
        setInput("");
        setContextNotice(
          `Library access is off for ${assistantProviderLabel(provider)}. Enable it in Assistant settings to include the ${
            context.kind === "review_card" ? "current card" : "selection"
          }.`,
        );
      } else {
        setContextNotice(null);
        setPendingContext(context);
        setInput(prompt);
      }
      window.setTimeout(() => composerRef.current?.focus(), 0);
    });
  }, [events, provider]);

  // A Browse action hands the selection to the bulk-job setup. A finished job
  // is replaced; an active one is kept so its progress is not lost.
  useEffect(() => {
    return events.on("assistant.bulkRequested", ({ noteIds, query }) => {
      const current = jobRef.current;
      if (
        current &&
        (current.status === "running" || current.status === "paused")
      ) {
        return;
      }
      if (current) {
        updateJob(null);
      }
      setBulkScope({ noteIds, query });
      setBulkInstruction("");
      setError(null);
    });
  }, [events]);

  // Closing the panel stops the loop between batches; the cursor is kept.
  useEffect(() => {
    jobMountedRef.current = true;
    return () => {
      jobMountedRef.current = false;
      jobRunRef.current += 1;
      const current = jobRef.current;
      if (current?.status === "running") {
        saveBulkJob({ ...current, status: "paused" });
      }
    };
  }, []);

  const providerLabel = assistantProviderLabel(provider);
  const chatModel =
    active?.model && isAssistantModel(provider, active.model)
      ? active.model
      : defaultModel;
  const chatModels = providerModels(provider);
  const uploadedFiles =
    active?.messages.flatMap((turn) => turn.attachments ?? []) ?? [];

  const history = sortConversations(
    conversations.filter((conversation) => conversation.messages.length > 0),
  );
  const matches = filterConversations(history, searchQuery);
  const pinnedChats = matches.filter(
    (conversation) => conversation.pinned && !conversation.archived,
  );
  const recentChats = matches.filter(
    (conversation) => !conversation.pinned && !conversation.archived,
  );
  const archivedChats = matches.filter(
    (conversation) => conversation.archived,
  );
  const shownRecents = expanded ? recentChats : recentChats.slice(0, PAGE_SIZE);

  function openSettings() {
    setDrawerOpen(false);
    setKeyDraft("");
    setDialogProvider(provider);
    setDialogModel(loadAssistantModel(provider));
    setDialogSavedKey(loadAssistantApiKey(provider));
    setDialogLibraryRead(loadAssistantLibraryRead(provider));
    setDialogPropose(loadAssistantPropose(provider));
    setDialogProvenance(loadAssistantProvenance(provider));
    setConsentPending(false);
    setProposeConsentPending(false);
    setSettingsOpen(true);
  }

  function closeSettings() {
    setSettingsOpen(false);
    setKeyDraft("");
    setConsentPending(false);
    setProposeConsentPending(false);
  }

  function changeDialogProvider(next: AssistantProvider) {
    setDialogProvider(next);
    setDialogModel(loadAssistantModel(next));
    setDialogSavedKey(loadAssistantApiKey(next));
    setDialogLibraryRead(loadAssistantLibraryRead(next));
    setDialogPropose(loadAssistantPropose(next));
    setDialogProvenance(loadAssistantProvenance(next));
    setConsentPending(false);
    setProposeConsentPending(false);
    setKeyDraft("");
  }

  /** Consent is applied immediately so a revoke never depends on Save. */
  function applyLibraryRead(next: boolean) {
    setDialogLibraryRead(next);
    setConsentPending(false);
    saveAssistantLibraryRead(dialogProvider, next);
    if (!next) {
      setDialogPropose(false);
      saveAssistantPropose(dialogProvider, false);
    }
  }

  function applyPropose(next: boolean) {
    if (next && !dialogLibraryRead) {
      return;
    }
    setDialogPropose(next);
    setProposeConsentPending(false);
    saveAssistantPropose(dialogProvider, next);
  }

  function applyProvenance(next: boolean) {
    setDialogProvenance(next);
    saveAssistantProvenance(dialogProvider, next);
  }

  function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = keyDraft.trim();
    if (trimmed !== "") {
      saveAssistantApiKey(dialogProvider, trimmed);
    }
    saveAssistantProvider(dialogProvider);
    saveAssistantModel(dialogProvider, dialogModel);
    saveAssistantLibraryRead(dialogProvider, dialogLibraryRead);
    saveAssistantPropose(dialogProvider, dialogPropose);
    saveAssistantProvenance(dialogProvider, dialogProvenance);
    setProvider(dialogProvider);
    setDefaultModel(loadAssistantModel(dialogProvider));
    setApiKey(trimmed !== "" ? trimmed : loadAssistantApiKey(dialogProvider));
    closeSettings();
  }

  /** Model changes apply to this chat only; the settings dialog owns defaults. */
  function changeChatModel(next: string) {
    if (!active) {
      return;
    }
    updateConversation(active.id, (conversation) => ({
      ...conversation,
      model: next,
    }));
  }

  function removeKey() {
    clearAssistantApiKey(dialogProvider);
    setDialogSavedKey(null);
    setKeyDraft("");
    if (dialogProvider === provider) {
      setApiKey(null);
    }
  }

  function updateConversation(
    id: string,
    update: (conversation: AssistantConversation) => AssistantConversation,
  ) {
    setConversations((list) =>
      list.map((conversation) =>
        conversation.id === id ? update(conversation) : conversation,
      ),
    );
  }

  function startNewChat() {
    const existingEmpty = conversations.find(
      (conversation) =>
        conversation.messages.length === 0 && !conversation.archived,
    );
    if (existingEmpty) {
      setActiveId(existingEmpty.id);
    } else {
      const conversation = createConversation();
      setConversations((list) => [conversation, ...list]);
      setActiveId(conversation.id);
    }
    setMode("chat");
    setDrawerOpen(false);
    setInput("");
    setPendingAttachments([]);
    setError(null);
    closeRowEditor();
    cancelRename();
  }

  function openConversation(id: string) {
    setActiveId(id);
    setMode("chat");
    setDrawerOpen(false);
    setSearchOpen(false);
    setSearchQuery("");
    setInput("");
    setPendingAttachments([]);
    setError(null);
    closeRowEditor();
    cancelRename();
  }

  function togglePin() {
    if (!active) {
      return;
    }
    updateConversation(active.id, (conversation) => ({
      ...conversation,
      pinned: !conversation.pinned,
    }));
    setConversationMenuOpen(false);
  }

  function toggleArchive() {
    if (!active) {
      return;
    }
    const conversation = active;
    const archiving = !conversation.archived;
    updateConversation(conversation.id, (current) => ({
      ...current,
      archived: !current.archived,
      pinned: archiving ? false : current.pinned,
    }));
    if (archiving) {
      const remaining = conversations.filter(
        (candidate) => candidate.id !== conversation.id && !candidate.archived,
      );
      const next = sortConversations(remaining)[0] ?? createConversation();
      if (!remaining.some((candidate) => candidate.id === next.id)) {
        setConversations((list) => [next, ...list]);
      }
      setActiveId(next.id);
    }
    setConversationMenuOpen(false);
    setConfirmDelete(false);
    setShowFiles(false);
  }

  function removeConversation(targetId: string) {
    const remaining = conversations.filter(
      (candidate) => candidate.id !== targetId,
    );
    if (targetId !== activeId) {
      setConversations(remaining);
      return;
    }
    const next =
      sortConversations(remaining.filter((candidate) => !candidate.archived))[0] ??
      createConversation();
    setConversations(
      remaining.some((candidate) => candidate.id === next.id)
        ? remaining
        : [next, ...remaining],
    );
    setActiveId(next.id);
  }

  function deleteConversation() {
    if (!active) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    removeConversation(active.id);
    setConversationMenuOpen(false);
    setConfirmDelete(false);
    setShowFiles(false);
  }

  function closeRowEditor() {
    setRowMenuId(null);
    setRowConfirmDelete(false);
  }

  function beginRename(conversation: AssistantConversation) {
    setRowMenuId(null);
    setRowConfirmDelete(false);
    setRenamingId(conversation.id);
    setRenameDraft(conversation.title);
  }

  function commitRename(id: string) {
    if (renamingId !== id) {
      return;
    }
    const title = renameDraft.trim();
    if (title !== "") {
      updateConversation(id, (conversation) => ({ ...conversation, title }));
    }
    setRenamingId(null);
    setRenameDraft("");
  }

  function cancelRename() {
    setRenamingId(null);
    setRenameDraft("");
  }

  async function pickFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) {
      return;
    }
    setAttachOpen(false);
    const accepted: AssistantAttachment[] = [];
    for (const file of files.slice(0, MAX_PENDING_FILES)) {
      if (!isTextFile(file)) {
        setError(`${file.name} is not a text file.`);
        continue;
      }
      try {
        const content = await file.text();
        accepted.push({
          id: newAttachmentId(),
          name: file.name,
          content: content.slice(0, MAX_ATTACHMENT_CHARS),
        });
      } catch {
        setError(`Could not read ${file.name}.`);
      }
    }
    if (accepted.length > 0) {
      setPendingAttachments((list) => [...list, ...accepted]);
    }
  }

  function removePendingAttachment(id: string) {
    setPendingAttachments((list) =>
      list.filter((attachment) => attachment.id !== id),
    );
  }

  async function send() {
    if (!active || !apiKey || sending) {
      return;
    }
    const text = input.trim();
    if (
      text === "" &&
      pendingAttachments.length === 0 &&
      pendingContext === null
    ) {
      return;
    }
    const conversation = active;
    setSending(true);
    setError(null);

    // The card on screen and the note open in the Notes editor when the learner
    // sent this message. The tools read them on demand; nothing is attached to
    // the stored turn.
    const currentCard = getReviewCardSubject();
    const editingNote = getEditingNoteSubject();

    // The context event carries IDs only. Fetch the note now, under the same
    // read consent, so the provider gets the current content rather than a
    // stale snapshot from when the action was clicked.
    const libraryRead = loadAssistantLibraryRead(provider);
    let context = pendingContext;
    if (context?.kind === "review_card" && libraryRead) {
      try {
        const note = await client.getNote(context.noteId);
        context = { ...context, snapshot: formatNoteSnapshot(note) };
      } catch {
        // The IDs still identify the card; send the turn without a snapshot.
      }
    }

    const userTurn: ChatTurn = {
      role: "user",
      content: text,
      ...(pendingAttachments.length > 0
        ? { attachments: pendingAttachments }
        : {}),
      ...(context ? { context } : {}),
    };
    const nextMessages = [...conversation.messages, userTurn];
    const apiTurns: ChatTurn[] = nextMessages.map((turn) => ({
      role: turn.role,
      content: buildTurnContent(
        libraryRead ? turn : withoutLibraryContext(turn),
      ),
    }));
    const isFirstUserTurn = !conversation.messages.some(
      (turn) => turn.role === "user",
    );

    updateConversation(conversation.id, (current) => ({
      ...current,
      title: isFirstUserTurn
        ? deriveConversationTitle(nextMessages)
        : current.title,
      updatedAt: new Date().toISOString(),
      messages: nextMessages,
    }));
    setInput("");
    setPendingAttachments([]);
    setPendingContext(null);
    setContextNotice(null);
    setMessagesEndKey((key) => key + 1);

    try {
      const canRead = loadAssistantLibraryRead(provider);
      const canPropose = canRead && loadAssistantPropose(provider);
      const library = canRead
        ? {
            searchCards: (query: string, limit: number) =>
              client.searchBrowserCards({ query, limit }),
            getNote: (noteId: string) => client.getNote(noteId),
            getCurrentCard: async () => {
              if (!currentCard) {
                return null;
              }
              try {
                const note = await client.getNote(currentCard.noteId);
                return {
                  ...currentCard,
                  noteSnapshot: formatNoteSnapshot(note),
                };
              } catch {
                return currentCard;
              }
            },
            getEditingNote: async () => {
              if (!editingNote) {
                return null;
              }
              try {
                const note = await client.getNote(editingNote.noteId);
                return { ...editingNote, note };
              } catch {
                return editingNote;
              }
            },
            listDecks: () => client.listDecks(),
            listNoteTypes: () => client.listNoteTypes(),
            listTags: () => client.listTags(),
            createProposal: (body: AssistantProposalRequest) =>
              client.createAssistantProposal({
                ...body,
                client_request_id: newProposalRequestId(),
                kind: "create_notes",
                source_provider: provider,
                source_model: chatModel,
                provenance_tag: loadAssistantProvenance(provider),
                items: body.items.map((item) => ({
                  ...item,
                  importance_tier: item.importance_tier ?? "c",
                })),
              }),
            getInboxSummary: () => client.getAssistantInboxSummary(),
            findRelated: (body: {
              query?: string;
              note_id?: string;
              filter?: string;
              limit?: number;
            }) =>
              client.searchRetrieval({
                ...body,
                filter: body.filter ?? "",
                limit: body.limit ?? 10,
              }),
            getSelection: (offset: number, limit: number) =>
              client.getAssistantSelection({
                scope: selectionScope(context),
                offset,
                limit,
              }),
            createTagProposal: (body: AssistantTagProposalRequest) =>
              client.createAssistantTagProposal({
                ...body,
                client_request_id: newProposalRequestId(),
                selection: selectionScope(context),
              }),
            createUpdateProposal: (body: AssistantUpdateProposalRequest) => {
              // The note open in the editor is the target; confine the draft to
              // it even when a Browse selection is also attached.
              const scope = editingNote
                ? { note_ids: [editingNote.noteId], query: "" }
                : optionalSelectionScope(context);
              return client.createAssistantUpdateProposal({
                ...body,
                client_request_id: newProposalRequestId(),
                ...(scope ? { selection: scope } : {}),
              });
            },
            listPresets: () => client.listPresets(),
            createDeckProposal: (body: AssistantDeckProposalRequest) =>
              client.createAssistantDeckProposal({
                ...body,
                client_request_id: newProposalRequestId(),
              }),
            createMoveProposal: (body: AssistantMoveProposalRequest) => {
              const scope = optionalSelectionScope(context);
              return client.createAssistantMoveProposal({
                ...body,
                client_request_id: newProposalRequestId(),
                ...(scope ? { selection: scope } : {}),
              });
            },
          }
        : undefined;
      const reply = await askAssistant(
        provider,
        apiKey,
        apiTurns,
        chatModel,
        library,
        canPropose,
        {
          reviewCardOpen: currentCard !== null,
          editingNoteOpen: editingNote !== null,
        },
      );
      updateConversation(conversation.id, (current) => ({
        ...current,
        updatedAt: new Date().toISOString(),
        messages: [
          ...current.messages,
          {
            role: "assistant",
            content: reply.text || "(No response.)",
            ...(reply.receipts.length > 0
              ? { receipts: reply.receipts }
              : {}),
          },
        ],
      }));
    } catch (caught) {
      setError(assistantErrorMessage(caught));
    } finally {
      setSending(false);
    }
  }

  function updateJob(next: BulkJob | null) {
    jobRef.current = next;
    setBulkJob(next);
    saveBulkJob(next);
  }

  /** Resolve the job's selection to a concrete, bounded note-id list. */
  async function resolveBulkNoteIds(scope: BulkJobScope): Promise<string[]> {
    if (scope.noteIds.length > 0) {
      return [...new Set(scope.noteIds)].slice(0, BULK_SELECTION_MAX);
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    let offset = 0;
    while (ids.length < BULK_SELECTION_MAX) {
      const page = await client.getAssistantSelection({
        scope: { note_ids: [], query: scope.query },
        offset,
        limit: 50,
      });
      for (const item of page.items) {
        if (!seen.has(item.note_id)) {
          seen.add(item.note_id);
          ids.push(item.note_id);
        }
        if (ids.length >= BULK_SELECTION_MAX) {
          break;
        }
      }
      if (!page.has_more || page.items.length === 0) {
        break;
      }
      offset += page.items.length;
    }
    return ids;
  }

  /** The tool surface for one bulk batch: the batch is the only scope. */
  function bulkLibrary(batchIds: string[]): AssistantLibraryReader {
    const scope = { note_ids: batchIds, query: "" };
    return {
      searchCards: (query, limit) =>
        client.searchBrowserCards({ query, limit }),
      getNote: (noteId) => client.getNote(noteId),
      listDecks: () => client.listDecks(),
      listNoteTypes: () => client.listNoteTypes(),
      listTags: () => client.listTags(),
      listPresets: () => client.listPresets(),
      getSelection: (offset, limit) =>
        client.getAssistantSelection({ scope, offset, limit }),
      createTagProposal: (body: AssistantTagProposalRequest) =>
        client.createAssistantTagProposal({
          ...body,
          client_request_id: newProposalRequestId(),
          selection: scope,
        }),
    };
  }

  /**
   * Walk the job's notes in visible batches. Each batch is one provider turn
   * that drafts a tag proposal; nothing is applied. Pause, cancel, and closing
   * the panel stop the loop between batches without losing the cursor.
   */
  async function runBulkJob(initial: BulkJob) {
    if (!apiKey) {
      return;
    }
    if (!loadAssistantLibraryRead(provider)) {
      updateJob({
        ...initial,
        status: "paused",
        error: "Library access is off. Enable it to run this job.",
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    const run = ++jobRunRef.current;
    let job: BulkJob = {
      ...initial,
      status: "running",
      error: null,
      updatedAt: new Date().toISOString(),
    };
    updateJob(job);
    while (jobMountedRef.current && jobRunRef.current === run) {
      const slice = nextBulkSlice(job);
      if (!slice) {
        updateJob({
          ...job,
          status: "done",
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      try {
        const page = await client.getAssistantSelection({
          scope: { note_ids: slice.ids, query: "" },
          offset: 0,
          limit: slice.ids.length,
        });
        if (page.items.length === 0) {
          throw new Error("The notes in this batch no longer exist.");
        }
        const notes = page.items.map((item) => ({
          noteId: item.note_id,
          preview: item.preview,
          tags: item.tags,
        }));
        const reply = await askAssistant(
          provider,
          apiKey,
          [
            {
              role: "user",
              content: buildBulkTagPrompt(job.instruction, notes),
            },
          ],
          chatModel,
          bulkLibrary(slice.ids),
          true,
        );
        const created = reply.receipts.filter((receipt) => receipt.batchId);
        if (created.length === 0) {
          if (jobRunRef.current !== run) {
            return;
          }
          updateJob({
            ...job,
            status: "error",
            error:
              reply.text ||
              "The assistant did not create a proposal for this batch.",
            updatedAt: new Date().toISOString(),
          });
          return;
        }
        // A pause or cancel may have landed while the provider was answering.
        // Record the batch it already created, but keep the chosen status.
        const latest = jobRef.current;
        const status =
          latest && latest.id === job.id && latest.status !== "running"
            ? latest.status
            : "running";
        job = {
          ...job,
          status,
          cursor: job.cursor + slice.ids.length,
          batches: [
            ...job.batches,
            ...created.map((receipt) => ({
              batchId: receipt.batchId ?? "",
              count: slice.ids.length,
            })),
          ],
          updatedAt: new Date().toISOString(),
        };
        updateJob(job);
        if (status !== "running") {
          return;
        }
      } catch (caught) {
        if (jobRunRef.current !== run) {
          return;
        }
        updateJob({
          ...job,
          status: "error",
          error: assistantErrorMessage(caught),
          updatedAt: new Date().toISOString(),
        });
        return;
      }
    }
    const current = jobRef.current;
    if (current && current.id === job.id && current.status === "running") {
      updateJob({
        ...current,
        status: "paused",
        updatedAt: new Date().toISOString(),
      });
    }
  }

  async function startBulkJob() {
    if (!bulkScope || !apiKey || bulkPreparing) {
      return;
    }
    if (
      !loadAssistantLibraryRead(provider) ||
      !loadAssistantPropose(provider)
    ) {
      setError(
        "Enable Library access and Propose changes in Assistant settings first.",
      );
      return;
    }
    if (bulkInstruction.trim() === "") {
      setError("Describe what each batch should do, for example which tags to add.");
      return;
    }
    setBulkPreparing(true);
    setError(null);
    try {
      const noteIds = await resolveBulkNoteIds(bulkScope);
      if (noteIds.length === 0) {
        setError("The selection has no notes.");
        return;
      }
      const job = createBulkJob({
        scope: bulkScope,
        instruction: bulkInstruction,
        batchSize: bulkBatchSize,
        noteIds,
      });
      updateJob(job);
      setBulkScope(null);
      void runBulkJob(job);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not prepare the bulk job.",
      );
    } finally {
      setBulkPreparing(false);
    }
  }

  function pauseBulkJob() {
    jobRunRef.current += 1;
    const current = jobRef.current;
    if (current && current.status === "running") {
      updateJob({
        ...current,
        status: "paused",
        updatedAt: new Date().toISOString(),
      });
    }
  }

  function resumeBulkJob() {
    const current = jobRef.current;
    if (!current) {
      return;
    }
    if (!loadAssistantLibraryRead(provider)) {
      updateJob({
        ...current,
        status: "paused",
        error: "Library access is off. Enable it to resume this job.",
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    void runBulkJob({ ...current, status: "running", error: null });
  }

  function cancelBulkJob() {
    jobRunRef.current += 1;
    const current = jobRef.current;
    if (current) {
      updateJob({
        ...current,
        status: "cancelled",
        updatedAt: new Date().toISOString(),
      });
    }
  }

  function dismissBulkJob() {
    if (jobRef.current?.status === "running") {
      return;
    }
    updateJob(null);
  }

  async function copyReply(index: number, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      window.setTimeout(() => {
        setCopiedIndex((current) => (current === index ? null : current));
      }, 1500);
    } catch {
      setError("Could not copy this reply.");
    }
  }

  function onMessageContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    const selection = quickNoteSelectionFrom(
      event.currentTarget.ownerDocument,
      event.currentTarget,
    );
    if (selection === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setSelectionMenu({
      x: selection.rect.left,
      y: selection.rect.bottom,
      text: selection.text,
    });
  }

  function copySelection(text: string) {
    const clipboard =
      rootRef.current?.ownerDocument.defaultView?.navigator.clipboard ??
      navigator.clipboard;
    if (!clipboard) {
      setError("Could not copy the selection.");
      return;
    }
    void clipboard
      .writeText(text)
      .catch(() => setError("Could not copy the selection."));
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function selectMode(next: AssistantMode) {
    setMode(next);
    setDrawerOpen(false);
  }

  function renderHistoryRow(
    conversation: AssistantConversation,
    icon: ReactNode,
  ) {
    const isActive = conversation.id === activeId;
    const menuOpen = rowMenuId === conversation.id;
    return (
      <div
        key={conversation.id}
        className={styles.historyRow}
        ref={menuOpen ? rowMenuRef : undefined}
      >
        {renamingId === conversation.id ? (
          <input
            className={styles.renameInput}
            aria-label="Rename conversation"
            autoFocus
            value={renameDraft}
            onChange={(event) => setRenameDraft(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => commitRename(conversation.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitRename(conversation.id);
              } else if (event.key === "Escape") {
                event.stopPropagation();
                cancelRename();
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={`${styles.historyItem} ${
              isActive ? styles.historyActive : ""
            }`}
            onClick={() => openConversation(conversation.id)}
          >
            {icon}
            <span className={styles.historyLabel}>{conversation.title}</span>
          </button>
        )}
        <button
          type="button"
          className={styles.rowMenuButton}
          aria-label={`Options for ${conversation.title}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setRowMenuId(menuOpen ? null : conversation.id);
            setRowConfirmDelete(false);
          }}
        >
          <EllipsisIcon size={14} />
        </button>
        {menuOpen ? (
          <div
            className={styles.rowMenu}
            role="menu"
            aria-label={`Options for ${conversation.title}`}
          >
            {conversation.archived ? null : (
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={() => {
                  updateConversation(conversation.id, (current) => ({
                    ...current,
                    pinned: !current.pinned,
                  }));
                  closeRowEditor();
                }}
              >
                <PinIcon size={15} />
                <span>{conversation.pinned ? "Unpin" : "Pin"}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => beginRename(conversation)}
            >
              <PencilIcon size={15} />
              <span>Rename</span>
            </button>
            <div className={styles.menuDivider} />
            <button
              type="button"
              role="menuitem"
              className={`${styles.menuItem} ${styles.menuDanger}`}
              onClick={() => {
                if (!rowConfirmDelete) {
                  setRowConfirmDelete(true);
                  return;
                }
                removeConversation(conversation.id);
                closeRowEditor();
              }}
            >
              <TrashIcon size={15} />
              <span>{rowConfirmDelete ? "Confirm delete" : "Delete"}</span>
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const messages = active?.messages ?? [];
  const bulkProgress = bulkJob ? bulkJobProgress(bulkJob) : null;
  const bulkStatusLabel = bulkJob
    ? {
        running: "Running",
        paused: "Paused",
        done: "Done",
        cancelled: "Cancelled",
        error: "Stopped",
      }[bulkJob.status]
    : "";
  const canSend =
    !sending &&
    (input.trim() !== "" ||
      pendingAttachments.length > 0 ||
      pendingContext !== null);

  return (
    <div
      ref={rootRef}
      className={styles.root}
      style={
        { "--assistant-font-scale": String(fontSize / 100) } as CSSProperties
      }
    >
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Chat history"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <MenuIcon size={18} />
        </button>
        <div className={styles.segments} role="group" aria-label="Assistant mode">
          <button
            type="button"
            className={styles.segment}
            aria-pressed={mode === "chat"}
            onClick={() => selectMode("chat")}
          >
            Chat
          </button>
          <button
            type="button"
            className={styles.segment}
            aria-pressed={mode === "skills"}
            onClick={() => selectMode("skills")}
          >
            Skills
          </button>
        </div>
        <div className={styles.toolbarRight}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="AI Inbox"
            title="AI Inbox"
            onClick={() =>
              events.emit("assistant.inboxRequested", { batchId: null })
            }
          >
            <InboxIcon size={17} />
          </button>
          {mode === "chat" && messages.length > 0 ? (
            <div className={styles.actionPill}>
              <button
                type="button"
                className={styles.pillButton}
                aria-label="New chat"
                title="New chat"
                onClick={startNewChat}
              >
                <NewChatIcon size={17} />
              </button>
              <div className={styles.menuWrap} ref={conversationMenuRef}>
                <button
                  type="button"
                  className={styles.pillButton}
                  aria-label="Conversation options"
                  aria-haspopup="menu"
                  aria-expanded={conversationMenuOpen}
                  onClick={() => {
                    setConversationMenuOpen((open) => !open);
                    setConfirmDelete(false);
                    setShowFiles(false);
                  }}
                >
                  <EllipsisIcon size={17} />
                </button>
                {conversationMenuOpen && active ? (
                  <div
                    className={styles.conversationMenu}
                    role="menu"
                    aria-label="Conversation options"
                  >
                    <div className={styles.menuTitle}>{active.title}</div>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      disabled
                      title="Not available yet"
                    >
                      <ShareIcon size={16} />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={togglePin}
                    >
                      <PinIcon size={16} />
                      <span>{active.pinned ? "Unpin" : "Pin"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      disabled
                      title="Not available yet"
                    >
                      <FolderIcon size={16} />
                      <span>Add to project</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      disabled
                      title="Not available yet"
                    >
                      <LockIcon size={16} />
                      <span>Lock chat</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      disabled={uploadedFiles.length === 0}
                      onClick={() => setShowFiles((open) => !open)}
                    >
                      <PaperclipIcon size={16} />
                      <span>
                        Uploaded files
                        {uploadedFiles.length > 0
                          ? ` (${uploadedFiles.length})`
                          : ""}
                      </span>
                    </button>
                    {showFiles && uploadedFiles.length > 0 ? (
                      <ul className={styles.fileList}>
                        {uploadedFiles.map((file) => (
                          <li key={file.id}>{file.name}</li>
                        ))}
                      </ul>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      disabled
                      title="Not available yet"
                    >
                      <SearchIcon size={16} />
                      <span>Find in chat</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={toggleArchive}
                    >
                      <ArchiveIcon size={16} />
                      <span>{active.archived ? "Unarchive" : "Archive"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.menuItem} ${styles.menuDanger}`}
                      onClick={deleteConversation}
                    >
                      <TrashIcon size={16} />
                      <span>{confirmDelete ? "Confirm delete" : "Delete"}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="New chat"
              title="New chat"
              onClick={startNewChat}
            >
              <NewChatIcon size={17} />
            </button>
          )}
        </div>
      </div>

      {mode === "skills" ? (
        <div className={styles.skills}>
          <h2 className={styles.skillsTitle}>Skills</h2>
          <p className={styles.skillsText}>
            Skills are not available yet. Reusable study workflows will appear
            here in a later release.
          </p>
        </div>
      ) : (
        <div className={styles.chat}>
          <div
            className={styles.messages}
            ref={listRef}
            aria-label="Assistant conversation"
          >
            {messages.length === 0 ? (
              <div className={styles.empty}>
                <p className={styles.emptyText}>
                  {apiKey
                    ? "Ask about your cards, FSRS scheduling, or study plans."
                    : "Add an API key to start chatting."}
                </p>
                {!apiKey ? (
                  <button
                    type="button"
                    className={styles.emptyAction}
                    onClick={openSettings}
                  >
                    Add API key
                  </button>
                ) : null}
              </div>
            ) : (
              messages.map((turn, index) =>
                turn.role === "user" ? (
                  <div key={`${index}-user`} className={styles.userTurn}>
                    {turn.content !== "" ? (
                      <div className={styles.userBubble}>{turn.content}</div>
                    ) : null}
                    {turn.context ||
                    (turn.attachments && turn.attachments.length > 0) ? (
                      <div className={styles.attachmentChips}>
                        {turn.context ? (
                          <span
                            className={styles.contextChip}
                            data-testid="assistant-turn-context"
                          >
                            <span
                              className={styles.contextDot}
                              aria-hidden="true"
                            />
                            {contextSummary(turn.context)}
                          </span>
                        ) : null}
                        {turn.attachments?.map((file) => (
                          <span key={file.id} className={styles.attachmentChip}>
                            <PaperclipIcon size={12} />
                            {file.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div key={`${index}-assistant`} className={styles.assistantTurn}>
                    {turn.receipts && turn.receipts.length > 0 ? (
                      <details className={styles.receipts}>
                        <summary className={styles.receiptsSummary}>
                          {turn.receipts.some((receipt) => receipt.batchId)
                            ? "Assistant actions"
                            : "Library lookups"}{" "}
                          ({turn.receipts.length})
                        </summary>
                        <ul className={styles.receiptsList}>
                          {turn.receipts.map((receipt, receiptIndex) => (
                            <li key={`${receipt.tool}-${receiptIndex}`}>
                              {receipt.summary}
                              {receipt.batchId ? (
                                <button
                                  type="button"
                                  className={styles.receiptAction}
                                  onClick={() =>
                                    events.emit("assistant.inboxRequested", {
                                      batchId: receipt.batchId ?? null,
                                    })
                                  }
                                >
                                  Open AI Inbox
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                    <div
                      className={styles.markdown}
                      data-quick-note-selection="true"
                      onContextMenu={onMessageContextMenu}
                    >
                      <AssistantMarkdown content={turn.content} />
                    </div>
                    <div className={styles.messageActions}>
                      <button
                        type="button"
                        className={styles.messageAction}
                        aria-label={`Copy reply ${index}`}
                        title="Copy"
                        onClick={() => void copyReply(index, turn.content)}
                      >
                        <CopyIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className={styles.messageAction}
                        aria-label={`Bad response ${index}`}
                        title="Not available yet"
                        disabled
                      >
                        <ThumbsDownIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className={styles.messageAction}
                        aria-label={`Read aloud ${index}`}
                        title="Not available yet"
                        disabled
                      >
                        <SpeakerIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className={styles.messageAction}
                        aria-label={`Share reply ${index}`}
                        title="Not available yet"
                        disabled
                      >
                        <ShareIcon size={15} />
                      </button>
                      {copiedIndex === index ? (
                        <span className={styles.copied} role="status">
                          Copied
                        </span>
                      ) : null}
                    </div>
                  </div>
                ),
              )
            )}
            {sending ? (
              <div className={styles.typing} aria-label="Assistant is typing">
                <span />
                <span />
                <span />
              </div>
            ) : null}
          </div>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {pendingAttachments.length > 0 ? (
            <div className={styles.pendingFiles}>
              {pendingAttachments.map((file) => (
                <span key={file.id} className={styles.attachmentChip}>
                  <PaperclipIcon size={12} />
                  {file.name}
                  <button
                    type="button"
                    className={styles.chipRemove}
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removePendingAttachment(file.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {pendingContext ? (
            <div
              className={styles.pendingFiles}
              data-testid="assistant-pending-context"
            >
              <span className={styles.contextChip}>
                <span className={styles.contextDot} aria-hidden="true" />
                {contextSummary(pendingContext)}
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label="Remove attached context"
                  onClick={() => setPendingContext(null)}
                >
                  ×
                </button>
              </span>
            </div>
          ) : null}
          {contextNotice ? (
            <p className={styles.contextNotice} role="status">
              {contextNotice}
            </p>
          ) : null}
          {bulkJob ? (
            <div className={styles.bulkJob} data-testid="assistant-bulk-job">
              <div className={styles.bulkJobHeader}>
                <span className={styles.bulkJobTitle}>
                  Bulk job · {bulkStatusLabel}
                </span>
                <button
                  type="button"
                  className={styles.bulkDismiss}
                  aria-label="Dismiss bulk job"
                  disabled={bulkJob.status === "running"}
                  onClick={dismissBulkJob}
                >
                  ×
                </button>
              </div>
              <p className={styles.bulkJobText}>{bulkJob.instruction}</p>
              <div
                className={styles.bulkTrack}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={bulkProgress?.total ?? 0}
                aria-valuenow={bulkProgress?.done ?? 0}
                aria-label="Bulk job progress"
              >
                <span
                  className={styles.bulkFill}
                  style={{ width: `${bulkProgress?.percent ?? 0}%` }}
                />
              </div>
              <p className={styles.bulkJobMeta}>
                {bulkProgress?.done ?? 0} of {bulkProgress?.total ?? 0} notes ·{" "}
                {bulkJob.batches.length} proposal batch
                {bulkJob.batches.length === 1 ? "" : "es"}
              </p>
              {bulkJob.error ? (
                <p className={styles.error} role="alert">
                  {bulkJob.error}
                </p>
              ) : null}
              <div className={styles.bulkJobActions}>
                {bulkJob.status === "running" ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={pauseBulkJob}
                  >
                    Pause
                  </button>
                ) : null}
                {bulkJob.status === "paused" ||
                bulkJob.status === "error" ? (
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={!apiKey}
                    onClick={resumeBulkJob}
                  >
                    Resume
                  </button>
                ) : null}
                {bulkJob.status === "running" ||
                bulkJob.status === "paused" ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={cancelBulkJob}
                  >
                    Cancel job
                  </button>
                ) : null}
                {bulkJob.batches.length > 0 ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() =>
                      events.emit("assistant.inboxRequested", {
                        batchId: null,
                      })
                    }
                  >
                    Open AI Inbox
                  </button>
                ) : null}
              </div>
            </div>
          ) : bulkScope ? (
            <div className={styles.bulkJob} data-testid="assistant-bulk-setup">
              <p className={styles.bulkJobTitle}>Bulk job</p>
              <p className={styles.bulkJobText}>
                {bulkScope.noteIds.length > 0
                  ? `${bulkScope.noteIds.length} selected notes`
                  : `The active filter “${bulkScope.query}”`}
                . Each batch becomes a proposal in the AI Inbox; nothing is
                applied automatically.
              </p>
              <label className={styles.bulkField}>
                Instruction
                <input
                  className={styles.bulkInput}
                  value={bulkInstruction}
                  onChange={(event) =>
                    setBulkInstruction(event.target.value)
                  }
                  placeholder="For example: add the tag biology::cell"
                />
              </label>
              <label className={styles.bulkField}>
                Notes per batch
                <NumberInput
                  className={styles.bulkInput}
                  min={BULK_BATCH_MIN}
                  max={BULK_BATCH_MAX}
                  value={bulkBatchSize}
                  fallback={BULK_BATCH_DEFAULT}
                  onChange={(value) =>
                    setBulkBatchSize(clampBulkBatchSize(value))
                  }
                />
              </label>
              <p className={styles.bulkJobMeta}>
                {bulkScope.noteIds.length > 0
                  ? `Estimated provider calls: ${estimateBulkBatches(
                      bulkScope.noteIds.length,
                      bulkBatchSize,
                    )}`
                  : `One provider call per ${bulkBatchSize} notes`}
              </p>
              <div className={styles.bulkJobActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setBulkScope(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={bulkPreparing || !apiKey}
                  onClick={() => void startBulkJob()}
                >
                  {bulkPreparing ? "Preparing…" : "Start bulk job"}
                </button>
              </div>
            </div>
          ) : null}
          <div className={styles.modelRow}>
            <label className={styles.modelLabel} htmlFor="assistant-chat-model">
              Model
            </label>
            <select
              id="assistant-chat-model"
              className={styles.modelSelect}
              title="Model for this chat"
              value={chatModel}
              disabled={sending}
              onChange={(event) => changeChatModel(event.target.value)}
            >
              {chatModels.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
            </select>
          </div>
          {provider === "deepseek" && chatModel === "deepseek-flash" ? (
            <p className={styles.modelHint} role="note">
              V4.1 Flash ignores web search. Choose V4 Pro to let the assistant
              search the web.
            </p>
          ) : null}
          <div className={styles.composer}>
            <div className={styles.attachWrap} ref={attachWrapRef}>
              <button
                type="button"
                className={styles.composerButton}
                aria-label="Add attachment"
                aria-haspopup="menu"
                aria-expanded={attachOpen}
                onClick={() => setAttachOpen((open) => !open)}
              >
                <PlusIcon size={19} />
              </button>
              {attachOpen ? (
                <div
                  className={styles.attachMenu}
                  role="menu"
                  aria-label="Add attachment"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.attachItem}
                    disabled
                    title="Not available yet"
                  >
                    <span className={styles.attachIcon}>
                      <CameraIcon size={17} />
                    </span>
                    Camera
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.attachItem}
                    disabled
                    title="Not available yet"
                  >
                    <span className={styles.attachIcon}>
                      <PhotoIcon size={17} />
                    </span>
                    Photos
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.attachItem}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <span className={styles.attachIcon}>
                      <PaperclipIcon size={17} />
                    </span>
                    Files
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.attachItem}
                    disabled
                    title="Not available yet"
                  >
                    <span className={styles.attachIcon}>
                      <PluginsIcon size={17} />
                    </span>
                    Plugins
                  </button>
                </div>
              ) : null}
              <input
                ref={fileInputRef}
                type="file"
                className={styles.fileInput}
                accept="text/*,.md,.markdown,.txt,.csv,.tsv,.json,.log,.yaml,.yml"
                multiple
                onChange={(event) => void pickFiles(event)}
              />
            </div>
            <textarea
              ref={composerRef}
              className={styles.input}
              aria-label="Message the assistant"
              placeholder={
                apiKey ? `Ask ${providerLabel}` : "Add an API key to chat"
              }
              rows={1}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onComposerKeyDown}
              disabled={!apiKey || sending}
            />
            {canSend ? (
              <button
                type="button"
                className={styles.sendButton}
                aria-label="Send message"
                title="Send"
                onClick={() => void send()}
              >
                <ArrowUpIcon size={18} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.composerButton}
                  aria-label="Voice input"
                  title="Not available yet"
                  disabled
                >
                  <MicIcon size={18} />
                </button>
                <button
                  type="button"
                  className={styles.voiceButton}
                  aria-label="Voice mode"
                  title="Not available yet"
                  disabled
                >
                  <VoiceIcon size={18} />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {drawerOpen ? (
        <div
          className={styles.drawer}
          ref={drawerRef}
          tabIndex={-1}
          aria-label="Chat history"
        >
          <div className={styles.drawerHeader}>
            {searchOpen ? (
              <input
                className={styles.searchInput}
                aria-label="Search chats"
                placeholder="Search chats"
                autoFocus
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            ) : (
              <h2 className={styles.drawerTitle}>Assistant</h2>
            )}
            <button
              type="button"
              className={styles.iconButton}
              aria-label={searchOpen ? "Close search" : "Search chats"}
              onClick={() => {
                setSearchOpen((open) => !open);
                setSearchQuery("");
                closeRowEditor();
                cancelRename();
              }}
            >
              <SearchIcon size={18} />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Close chat history"
              onClick={() => {
                setDrawerOpen(false);
                setSearchOpen(false);
                setSearchQuery("");
                closeRowEditor();
                cancelRename();
              }}
            >
              <CloseIcon size={18} />
            </button>
          </div>
          <div className={styles.drawerList}>
            {pinnedChats.length > 0 ? (
              <section aria-label="Pinned">
                <h3 className={styles.sectionTitle}>Pinned</h3>
                {pinnedChats.map((conversation) =>
                  renderHistoryRow(conversation, <PinIcon size={15} />),
                )}
              </section>
            ) : null}
            <section aria-label="Recents">
              <h3 className={styles.sectionTitle}>Recents</h3>
              {recentChats.length === 0 &&
              pinnedChats.length === 0 &&
              archivedChats.length === 0 ? (
                <p className={styles.historyEmpty}>
                  {searchQuery.trim() === ""
                    ? "No chats yet."
                    : "No matching chats."}
                </p>
              ) : (
                shownRecents.map((conversation) =>
                  renderHistoryRow(conversation, null),
                )
              )}
              {recentChats.length > PAGE_SIZE ? (
                <button
                  type="button"
                  className={styles.seeAll}
                  onClick={() => setExpanded((open) => !open)}
                >
                  {expanded ? "Show less" : "See all…"}
                </button>
              ) : null}
            </section>
            {archivedChats.length > 0 ? (
              <section aria-label="Archived">
                <h3 className={styles.sectionTitle}>Archived</h3>
                {archivedChats.map((conversation) =>
                  renderHistoryRow(conversation, <ArchiveIcon size={15} />),
                )}
              </section>
            ) : null}
          </div>
          <div className={styles.drawerFooter}>
            <button
              type="button"
              className={styles.newChatPill}
              onClick={startNewChat}
            >
              <NewChatIcon size={17} />
              New chat
            </button>
            <button
              type="button"
              className={styles.avatar}
              aria-label="Assistant settings"
              title="Assistant settings"
              onClick={openSettings}
            >
              <PersonIcon size={18} />
            </button>
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <div
          className={styles.backdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              closeSettings();
            }
          }}
        >
          <form
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Assistant settings"
            onSubmit={saveKey}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                closeSettings();
              }
            }}
          >
            <div className={styles.dialogHeader}>
              <h3 className={styles.dialogTitle}>Assistant settings</h3>
              <HelpButton
                topic="assistant"
                hint="Chat, provider keys, and library access for the assistant."
                subject="Assistant"
              />
              <button
                type="button"
                className={styles.close}
                aria-label="Close"
                onClick={closeSettings}
              >
                ×
              </button>
            </div>
            <label className={styles.dialogLabel} htmlFor="assistant-provider">
              Provider
            </label>
            <select
              id="assistant-provider"
              className={styles.providerSelect}
              value={dialogProvider}
              onChange={(event) =>
                changeDialogProvider(event.target.value as AssistantProvider)
              }
            >
              {ASSISTANT_PROVIDERS.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
            </select>
            <label className={styles.dialogLabel} htmlFor="assistant-model">
              Default model
            </label>
            <select
              id="assistant-model"
              className={styles.providerSelect}
              value={dialogModel}
              onChange={(event) => setDialogModel(event.target.value)}
            >
              {providerModels(dialogProvider).map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
            </select>
            <p className={styles.savedKey}>
              {dialogSavedKey ? (
                <>
                  Saved key: <strong>{maskApiKey(dialogSavedKey)}</strong>
                </>
              ) : (
                `No key saved for ${assistantProviderLabel(dialogProvider)}.`
              )}
            </p>
            <label className={styles.dialogLabel} htmlFor="assistant-key">
              API key
            </label>
            <input
              id="assistant-key"
              className={styles.keyInput}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={keyDraft}
              onChange={(event) => setKeyDraft(event.target.value)}
              placeholder={
                dialogSavedKey ? "Paste a replacement key" : "Paste the key"
              }
              autoFocus
            />
            <p className={styles.dialogNote}>
              Keys stay in this browser profile, one per provider, and are sent
              only to the selected provider.
            </p>
            <div className={styles.permissionBlock}>
              <div className={styles.dialogRow}>
                <span className={styles.dialogLabel}>Library access</span>
                <span className={styles.permissionStatus}>
                  {dialogLibraryRead ? "Allowed" : "Off"}
                </span>
              </div>
              <p className={styles.dialogNote}>
                While allowed, the assistant may look up your notes and cards,
                including a card or selection you attach to a message. Note and
                card content is sent to{" "}
                {assistantProviderLabel(dialogProvider)} only when it looks
                something up. You can revoke this at any time.
              </p>
              {consentPending ? (
                <div className={styles.consentBox}>
                  <p className={styles.consentText}>
                    Allow the assistant to send your note and card content to{" "}
                    {assistantProviderLabel(dialogProvider)} when it looks
                    something up?
                  </p>
                  <div className={styles.consentActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setConsentPending(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() => applyLibraryRead(true)}
                    >
                      Allow
                    </button>
                  </div>
                </div>
              ) : dialogLibraryRead ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => applyLibraryRead(false)}
                >
                  Revoke access
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setConsentPending(true)}
                >
                  Allow access…
                </button>
              )}
            </div>
            <div className={styles.permissionBlock}>
              <div className={styles.dialogRow}>
                <span className={styles.dialogLabel}>Propose changes</span>
                <span className={styles.permissionStatus}>
                  {dialogPropose ? "Allowed" : "Off"}
                </span>
              </div>
              <p className={styles.dialogNote}>
                While allowed, the assistant may draft new notes in the AI
                Inbox. Nothing is written until you approve a draft.
              </p>
              {!dialogLibraryRead ? (
                <p className={styles.dialogNote}>
                  Enable Library access first; drafts need the target note type
                  and deck.
                </p>
              ) : null}
              {proposeConsentPending ? (
                <div className={styles.consentBox}>
                  <p className={styles.consentText}>
                    Allow the assistant to draft notes in your AI Inbox? Drafts
                    are stored in this library and are not scheduled until you
                    approve them.
                  </p>
                  <div className={styles.consentActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setProposeConsentPending(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() => applyPropose(true)}
                    >
                      Allow
                    </button>
                  </div>
                </div>
              ) : dialogPropose ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => applyPropose(false)}
                >
                  Revoke proposing
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={!dialogLibraryRead}
                  onClick={() => setProposeConsentPending(true)}
                >
                  Allow proposing…
                </button>
              )}
              <label className={styles.provenanceRow}>
                <input
                  type="checkbox"
                  checked={dialogProvenance}
                  onChange={(event) =>
                    applyProvenance(event.target.checked)
                  }
                />
                Tag created notes with <code>ai::generated</code>
              </label>
            </div>
            <div className={styles.dialogRow}>
              <span className={styles.dialogLabel}>Text size</span>
              <div className={styles.fontControls}>
                <button
                  type="button"
                  className={styles.stepButton}
                  aria-label="Decrease text size"
                  disabled={fontSize <= ASSISTANT_FONT_SIZE_MIN}
                  onClick={() =>
                    setFontSize((size) =>
                      clampAssistantFontSize(
                        size - ASSISTANT_FONT_SIZE_STEP,
                      ),
                    )
                  }
                >
                  A−
                </button>
                <span className={styles.fontValue} aria-live="polite">
                  {fontSize}%
                </span>
                <button
                  type="button"
                  className={styles.stepButton}
                  aria-label="Increase text size"
                  disabled={fontSize >= ASSISTANT_FONT_SIZE_MAX}
                  onClick={() =>
                    setFontSize((size) =>
                      clampAssistantFontSize(
                        size + ASSISTANT_FONT_SIZE_STEP,
                      ),
                    )
                  }
                >
                  A+
                </button>
              </div>
            </div>
            <p className={styles.fontPreview}>Ask about your cards…</p>
            <p className={styles.dialogNote}>
              Text size affects only the assistant panel; the rest of the app
              keeps its own zoom.
            </p>
            <div className={styles.dialogActions}>
              {dialogSavedKey ? (
                <button
                  type="button"
                  className={styles.remove}
                  onClick={removeKey}
                >
                  Remove
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={closeSettings}
              >
                Cancel
              </button>
              <button type="submit" className={styles.primaryButton}>
                Save
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {selectionMenu !== null ? (
        <ContextMenu
          x={selectionMenu.x}
          y={selectionMenu.y}
          label="Selection"
          container={rootRef.current}
          testId="assistant-selection-menu"
          onClose={() => setSelectionMenu(null)}
          items={[
            {
              label: "Make quick note",
              title: "Start a Quick Note with the selected text",
              testId: "assistant-make-quick-note",
              onSelect: () =>
                events.emit("fastAdd.openRequested", {
                  text: selectionMenu.text,
                  deckId: null,
                  panelId: null,
                }),
            },
            {
              label: "Copy",
              title: "Copy the selected text",
              testId: "assistant-copy-selection",
              onSelect: () => copySelection(selectionMenu.text),
            },
          ]}
        />
      ) : null}
    </div>
  );
}
