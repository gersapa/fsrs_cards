import type {
  DeckOut,
  GroupOut,
  SessionSettingsSchema,
  SessionStateOut,
  TagOut,
} from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./BrowserPanel.module.css";

export function BrowserPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [groups, setGroups] = useState<GroupOut[]>([]);
  const [active, setActive] = useState<SessionStateOut | null>(null);
  const [deckId, setDeckId] = useState("");
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [tag, setTag] = useState("");
  const [groupId, setGroupId] = useState("");
  const [categoryOrder, setCategoryOrder] =
    useState<SessionSettingsSchema["category_order"]>("learning_review_new");
  const [withinOrder, setWithinOrder] =
    useState<SessionSettingsSchema["within_category_order"]>("priority_first");
  const [randomization, setRandomization] =
    useState<SessionSettingsSchema["randomization_mode"]>("within_band");
  const [explorationPercent, setExplorationPercent] = useState(10);
  const [newLimit, setNewLimit] = useState("");
  const [reviewLimit, setReviewLimit] = useState("");
  const [mode, setMode] = useState<"normal" | "filtered">("normal");
  const [includeNew, setIncludeNew] = useState(false);
  const [allowAhead, setAllowAhead] = useState(false);
  const [startAhead, setStartAhead] = useState(false);
  const [aheadHorizon, setAheadHorizon] = useState(1);
  const [aheadTarget, setAheadTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      client.listDecks(),
      client.listTags(),
      client.listGroups(),
      client.getActiveSession(),
    ])
      .then(([deckList, tagList, groupList, activeState]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setTags(tagList);
        setGroups(groupList);
        setActive(activeState);
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(caught instanceof Error ? caught.message : "Could not load the library.");
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  async function start() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const state = await client.startSession({
        mode,
        include_new: mode === "filtered" ? includeNew : false,
        allow_ahead: mode === "normal" ? allowAhead || startAhead : false,
        start_ahead: mode === "normal" ? startAhead : false,
        ahead_horizon_days: aheadHorizon,
        ahead_target_count:
          aheadTarget === "" ? null : Number(aheadTarget),
        scope: {
          deck_ids: deckId ? [deckId] : [],
          include_subdecks: includeSubdecks,
          tag: tag.trim() || null,
          group_id: groupId || null,
          card_ids: [],
          include_new: true,
        },
        settings: {
          category_order: categoryOrder,
          within_category_order: withinOrder,
          randomization_mode: randomization,
          exploration_percent: explorationPercent,
          new_limit: newLimit === "" ? null : Number(newLimit),
          review_limit: reviewLimit === "" ? null : Number(reviewLimit),
        },
      });      setActive(state);
      setMessage(`Started a session with ${state.counts.planned} planned cards.`);
      events.emit("session.started", { sessionId: state.session.session_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start the session.");
    } finally {
      setBusy(false);
    }
  }

  async function endActive() {
    if (!active) {
      return;
    }
    setBusy(true);
    try {
      const state = await client.endSession(active.session.session_id, {
        reason: "manual",
      });
      setActive(state);
      events.emit("session.ended", {
        sessionId: state.session.session_id,
        status: state.session.status,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not end the session.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="browser-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <h1>Start a session</h1>
        <p>Choose a scope, ordering, and randomization. Only due cards are planned.</p>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      {active ? (
        <div className={styles.active}>
          <strong>Active session</strong>
          <span>
            {active.counts.remaining} remaining · {active.counts.reviewed} reviewed ·{" "}
            {active.counts.skipped} skipped
          </span>
          <button className={styles.danger} type="button" onClick={endActive} disabled={busy}>
            End active session
          </button>
        </div>
      ) : null}

      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <fieldset>
          <legend>Scope</legend>
          <label>
            Deck
            <select
              aria-label="Scope deck"
              value={deckId}
              onChange={(event) => setDeckId(event.target.value)}
            >
              <option value="">All decks</option>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={includeSubdecks}
              onChange={(event) => setIncludeSubdecks(event.target.checked)}
            />
            Include subdecks
          </label>
          <label>
            Tag
            <input
              list="browser-tags"
              placeholder="any tag"
              value={tag}
              onChange={(event) => setTag(event.target.value)}
            />
            <datalist id="browser-tags">
              {tags.map((item) => (
                <option key={item.name} value={item.name} />
              ))}
            </datalist>
          </label>
          <label>
            Saved group
            <select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">None</option>
              {groups.map((group) => (
                <option key={group.group_id} value={group.group_id}>
                  {group.name} ({group.kind})
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        <fieldset>
          <legend>Session</legend>
          <label>
            Mode
            <select
              aria-label="Session mode"
              value={mode}
              onChange={(event) =>
                setMode(event.target.value as "normal" | "filtered")
              }
            >
              <option value="normal">Normal</option>
              <option value="filtered">Filtered review</option>
            </select>
          </label>
          {mode === "filtered" ? (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={includeNew}
                onChange={(event) => setIncludeNew(event.target.checked)}
              />
              Include new cards
            </label>
          ) : (
            <>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={allowAhead}
                  onChange={(event) => setAllowAhead(event.target.checked)}
                />
                Allow review ahead after the queue empties
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={startAhead}
                  onChange={(event) => setStartAhead(event.target.checked)}
                />
                Start with ahead cards
              </label>
              <label>
                Ahead horizon (days)
                <input
                  type="number"
                  min={1}
                  value={aheadHorizon}
                  onChange={(event) => setAheadHorizon(Number(event.target.value))}
                />
              </label>
              <label>
                Ahead target (optional)
                <input
                  type="number"
                  min={0}
                  placeholder="all in horizon"
                  value={aheadTarget}
                  onChange={(event) => setAheadTarget(event.target.value)}
                />
              </label>
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>Ordering</legend>
          <label>
            Category order
            <select
              value={categoryOrder}
              onChange={(event) =>
                setCategoryOrder(
                  event.target.value as SessionSettingsSchema["category_order"],
                )
              }
            >
              <option value="learning_review_new">Learning → review → new</option>
              <option value="learning_merged">Learning → merged review/new</option>
            </select>
          </label>
          <label>
            Within category
            <select
              value={withinOrder}
              onChange={(event) =>
                setWithinOrder(
                  event.target.value as SessionSettingsSchema["within_category_order"],
                )
              }
            >
              <option value="priority_first">Priority first</option>
              <option value="due_first">Due first</option>
            </select>
          </label>
        </fieldset>

        <fieldset>
          <legend>Randomization</legend>
          <label>
            Mode
            <select
              aria-label="Randomization mode"
              value={randomization}
              onChange={(event) =>
                setRandomization(
                  event.target.value as SessionSettingsSchema["randomization_mode"],
                )
              }
            >
              <option value="off">Off (strict priority)</option>
              <option value="within_band">Within-band shuffle</option>
              <option value="exploration">Exploration</option>
            </select>
          </label>
          <label>
            Exploration quota (%)
            <input
              type="number"
              min={0}
              max={100}
              value={explorationPercent}
              onChange={(event) => setExplorationPercent(Number(event.target.value))}
            />
          </label>
        </fieldset>

        <fieldset>
          <legend>Allowance overrides</legend>
          <label>
            New cards
            <input
              type="number"
              min={0}
              placeholder="preset default"
              value={newLimit}
              onChange={(event) => setNewLimit(event.target.value)}
            />
          </label>
          <label>
            Reviews
            <input
              type="number"
              min={0}
              placeholder="preset default"
              value={reviewLimit}
              onChange={(event) => setReviewLimit(event.target.value)}
            />
          </label>
        </fieldset>

        <div className={styles.actions}>
          <button className={styles.primary} type="submit" disabled={busy}>
            {busy
              ? "Starting…"
              : mode === "filtered"
                ? "Start filtered session"
                : "Start normal session"}
          </button>
        </div>
      </form>
    </section>
  );
}
