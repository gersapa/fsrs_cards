import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { AssistantMarkdown } from "./AssistantMarkdown";
import styles from "./AssistantChat.module.css";
import { useServices } from "./PanelServicesContext";

import {
  ArchiveIcon,
  ArrowUpIcon,
  CameraIcon,
  CloseIcon,
  CopyIcon,
  EllipsisIcon,
  FolderIcon,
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
  ASSISTANT_FONT_SIZE_MAX,
  ASSISTANT_FONT_SIZE_MIN,
  ASSISTANT_FONT_SIZE_STEP,
  ASSISTANT_PROVIDERS,
  MAX_ATTACHMENT_CHARS,
  assistantErrorMessage,
  assistantProviderLabel,
  askAssistant,
  buildTurnContent,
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
  saveAssistantProvider,
  saveConversations,
  sortConversations,
  type AssistantAttachment,
  type AssistantConversation,
  type AssistantMode,
  type AssistantProvider,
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

function isTextFile(file: File): boolean {
  return (
    file.type.startsWith("text/") || TEXT_FILE_EXTENSIONS.test(file.name)
  );
}

export function AssistantChat() {
  const { client } = useServices();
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
  const [consentPending, setConsentPending] = useState(false);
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

  const [attachOpen, setAttachOpen] = useState(false);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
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
    setConsentPending(false);
    setSettingsOpen(true);
  }

  function closeSettings() {
    setSettingsOpen(false);
    setKeyDraft("");
    setConsentPending(false);
  }

  function changeDialogProvider(next: AssistantProvider) {
    setDialogProvider(next);
    setDialogModel(loadAssistantModel(next));
    setDialogSavedKey(loadAssistantApiKey(next));
    setDialogLibraryRead(loadAssistantLibraryRead(next));
    setConsentPending(false);
    setKeyDraft("");
  }

  /** Consent is applied immediately so a revoke never depends on Save. */
  function applyLibraryRead(next: boolean) {
    setDialogLibraryRead(next);
    setConsentPending(false);
    saveAssistantLibraryRead(dialogProvider, next);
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
    if (text === "" && pendingAttachments.length === 0) {
      return;
    }
    const conversation = active;
    const userTurn: ChatTurn = {
      role: "user",
      content: text,
      ...(pendingAttachments.length > 0
        ? { attachments: pendingAttachments }
        : {}),
    };
    const nextMessages = [...conversation.messages, userTurn];
    const apiTurns: ChatTurn[] = nextMessages.map((turn) => ({
      role: turn.role,
      content: buildTurnContent(turn),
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
    setSending(true);
    setError(null);
    setMessagesEndKey((key) => key + 1);

    try {
      const library = loadAssistantLibraryRead(provider)
        ? {
            searchCards: (query: string, limit: number) =>
              client.searchBrowserCards({ query, limit }),
            getNote: (noteId: string) => client.getNote(noteId),
            listDecks: () => client.listDecks(),
            listNoteTypes: () => client.listNoteTypes(),
            listTags: () => client.listTags(),
          }
        : undefined;
      const reply = await askAssistant(
        provider,
        apiKey,
        apiTurns,
        chatModel,
        library,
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
  const canSend =
    !sending && (input.trim() !== "" || pendingAttachments.length > 0);

  return (
    <div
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
                    {turn.attachments && turn.attachments.length > 0 ? (
                      <div className={styles.attachmentChips}>
                        {turn.attachments.map((file) => (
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
                          Library lookups ({turn.receipts.length})
                        </summary>
                        <ul className={styles.receiptsList}>
                          {turn.receipts.map((receipt, receiptIndex) => (
                            <li key={`${receipt.tool}-${receiptIndex}`}>
                              {receipt.summary}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                    <div className={styles.markdown}>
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
                While allowed, the assistant may look up your notes and cards.
                Note and card content is sent to{" "}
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
    </div>
  );
}
