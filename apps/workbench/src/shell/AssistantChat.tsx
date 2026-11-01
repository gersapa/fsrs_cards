import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { AssistantMarkdown } from "./AssistantMarkdown";
import styles from "./AssistantChat.module.css";

import {
  ASSISTANT_PROVIDERS,
  assistantErrorMessage,
  assistantProviderLabel,
  askAssistant,
  clearAssistantApiKey,
  loadAssistantApiKey,
  loadAssistantProvider,
  maskApiKey,
  saveAssistantApiKey,
  saveAssistantProvider,
  type AssistantProvider,
  type ChatTurn,
} from "./assistant";

export function AssistantChat() {
  const [provider, setProvider] = useState<AssistantProvider>(() =>
    loadAssistantProvider(),
  );
  const [apiKey, setApiKey] = useState<string | null>(() =>
    loadAssistantApiKey(loadAssistantProvider()),
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [dialogProvider, setDialogProvider] = useState<AssistantProvider>(
    () => loadAssistantProvider(),
  );
  const [dialogSavedKey, setDialogSavedKey] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, sending]);

  const maskedKey = apiKey ? maskApiKey(apiKey) : "";
  const providerLabel = assistantProviderLabel(provider);

  function openKeyDialog() {
    setMenuOpen(false);
    setKeyDraft("");
    setDialogProvider(provider);
    setDialogSavedKey(loadAssistantApiKey(provider));
    setKeyDialogOpen(true);
  }

  function closeKeyDialog() {
    setKeyDialogOpen(false);
    setKeyDraft("");
  }

  function changeDialogProvider(next: AssistantProvider) {
    setDialogProvider(next);
    setDialogSavedKey(loadAssistantApiKey(next));
    setKeyDraft("");
  }

  function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = keyDraft.trim();
    if (trimmed !== "") {
      saveAssistantApiKey(dialogProvider, trimmed);
    }
    saveAssistantProvider(dialogProvider);
    setProvider(dialogProvider);
    setApiKey(trimmed !== "" ? trimmed : loadAssistantApiKey(dialogProvider));
    closeKeyDialog();
  }

  function removeKey() {
    clearAssistantApiKey(dialogProvider);
    setDialogSavedKey(null);
    setKeyDraft("");
    if (dialogProvider === provider) {
      setApiKey(null);
    }
  }

  function clearChat() {
    setMessages([]);
    setError(null);
    setMenuOpen(false);
  }

  async function send() {
    const text = input.trim();
    if (text === "" || !apiKey || sending) {
      return;
    }
    const next: ChatTurn[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setSending(true);
    setError(null);
    try {
      const reply = await askAssistant(provider, apiKey, next);
      setMessages([
        ...next,
        { role: "assistant", content: reply || "(No response.)" },
      ]);
    } catch (caught) {
      setError(assistantErrorMessage(caught));
    } finally {
      setSending(false);
    }
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <h2 className={styles.heading}>Assistant</h2>
        <div className={styles.menuWrap} ref={menuRef}>
          <button
            type="button"
            className={styles.menuButton}
            aria-label="Assistant options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            ⋯
          </button>
          {menuOpen ? (
            <div className={styles.menu} role="menu">
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={openKeyDialog}
              >
                {apiKey ? `${providerLabel} ${maskedKey}` : "API key"}
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={clearChat}
                disabled={messages.length === 0}
              >
                Clear chat
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className={styles.chat}>
        <div
          className={styles.messages}
          ref={listRef}
          aria-label="Assistant conversation"
        >
          {messages.length === 0 ? (
            <p className={styles.empty}>
              {apiKey
                ? "Ask about your cards, FSRS scheduling, or study plans."
                : `Add an ${providerLabel} API key from ⋯ to start chatting.`}
            </p>
          ) : (
            messages.map((turn, index) => (
              <div
                key={`${index}-${turn.role}`}
                className={`${styles.bubble} ${
                  turn.role === "user" ? styles.user : styles.assistant
                } ${turn.role === "assistant" ? styles.markdown : ""}`}
              >
                {turn.role === "assistant" ? (
                  <AssistantMarkdown content={turn.content} />
                ) : (
                  turn.content
                )}
              </div>
            ))
          )}
          {sending ? (
            <div
              className={`${styles.bubble} ${styles.assistant} ${styles.typing}`}
            >
              …
            </div>
          ) : null}
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.composer}>
          <textarea
            className={styles.input}
            aria-label="Message the assistant"
            placeholder={
              apiKey ? "Message the assistant…" : "Add an API key from ⋯"
            }
            rows={1}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onComposerKeyDown}
            disabled={!apiKey || sending}
          />
          <button
            type="button"
            className={styles.send}
            aria-label="Send message"
            onClick={() => void send()}
            disabled={!apiKey || sending || input.trim() === ""}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 12 20 4l-4 16-4-6-8-2Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
      {keyDialogOpen ? (
        <div
          className={styles.backdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              closeKeyDialog();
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
                closeKeyDialog();
              }
            }}
          >
            <div className={styles.dialogHeader}>
              <h3 className={styles.dialogTitle}>Assistant settings</h3>
              <button
                type="button"
                className={styles.close}
                aria-label="Close"
                onClick={closeKeyDialog}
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
                onClick={closeKeyDialog}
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
