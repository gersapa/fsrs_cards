import type {
  DeckOut,
  GroupOut,
  SessionSettingsSchema,
  SessionStateOut,
  TagOut,
  WeightProfileOut,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import { NumberInput } from "../../shell/NumberInput";
import type { PanelProps } from "../../shell/types";
import styles from "./BrowserPanel.module.css";

export function BrowserPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [groups, setGroups] = useState<GroupOut[]>([]);
  const [profiles, setProfiles] = useState<WeightProfileOut[]>([]);
  const [active, setActive] = useState<SessionStateOut | null>(null);
  const [deckId, setDeckId] = useState("");
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [tag, setTag] = useState("");
  const [groupId, setGroupId] = useState("");
  const [categoryOrder, setCategoryOrder] =
    useState<SessionSettingsSchema["category_order"]>("learning_review_new");
  const [withinOrder, setWithinOrder] =
    useState<SessionSettingsSchema["within_category_order"]>(
      "importance_first",
    );
  const [randomization, setRandomization] =
    useState<SessionSettingsSchema["randomization_mode"]>("within_band");
  const [explorationPercent, setExplorationPercent] = useState(10);
  const [newLimit, setNewLimit] = useState("");
  const [reviewLimit, setReviewLimit] = useState("");
  const [filtered, setFiltered] = useState(false);
  const [includeNew, setIncludeNew] = useState(true);
  const [target, setTarget] = useState("");
  const [weighted, setWeighted] = useState(false);
  const [profileId, setProfileId] = useState("");
  const [weights, setWeights] = useState<Record<string, number | undefined>>({});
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
      client.listWeightProfiles(),
      client.getActiveSession(),
    ])
      .then(([deckList, tagList, groupList, profileList, activeState]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setTags(tagList);
        setGroups(groupList);
        setProfiles(profileList);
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

  // The running-set strip must not go stale when another panel pauses, ends,
  // or resumes a set.
  useEffect(() => {
    let mounted = true;
    const refreshActive = () => {
      void client
        .getActiveSession()
        .then((state) => {
          if (mounted) {
            setActive(state);
          }
        })
        .catch(() => {
          // A transient read failure leaves the last known strip in place.
        });
    };
    const offs = [
      events.on("session.started", refreshActive),
      events.on("session.paused", refreshActive),
      events.on("session.ended", refreshActive),
      events.on("session.deleted", refreshActive),
      events.on("session.restored", refreshActive),
    ];
    return () => {
      mounted = false;
      offs.forEach((off) => off());
    };
  }, [client, events]);

  const includedDecks = useMemo(
    () =>
      Object.entries(weights).filter(
        ([, value]) => value !== undefined,
      ) as Array<[string, number]>,
    [weights],
  );

  function toggleDeckWeight(deckKey: string, checked: boolean) {
    setWeights((current) => {
      const next = { ...current };
      if (checked) {
        next[deckKey] = next[deckKey] ?? 100;
      } else {
        delete next[deckKey];
      }
      return next;
    });
  }

  function applyProfile(nextProfileId: string) {
    setProfileId(nextProfileId);
    const profile = profiles.find((item) => item.profile_id === nextProfileId);
    if (!profile) {
      // "None" means the user starts from a clean weight table, not the
      // previous profile's values.
      setWeights({});
      return;
    }
    const next: Record<string, number | undefined> = {};
    for (const [deck, tenths] of Object.entries(profile.weights)) {
      next[deck] = tenths / 10;
    }
    setWeights(next);
  }

  async function start() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const targetValue = target === "" ? null : Number(target);
      if (weighted) {
        if (targetValue === null || targetValue < 1) {
          throw new Error("A weighted set needs a target of at least 1.");
        }
        if (!profileId && includedDecks.length === 0) {
          throw new Error("Select a weight profile or at least one deck weight.");
        }
      }
      const state = await client.startSession({
        filtered,
        target_count: targetValue,
        allow_ahead: !filtered && (allowAhead || startAhead),
        start_ahead: !filtered && startAhead,
        ahead_horizon_days: aheadHorizon,
        ahead_target_count: aheadTarget === "" ? null : Number(aheadTarget),
        scope: {
          deck_ids: deckId ? [deckId] : [],
          include_subdecks: includeSubdecks,
          tag: tag.trim() || null,
          group_id: groupId || null,
          card_ids: [],
          include_new: includeNew,
        },
        settings: {
          category_order: categoryOrder,
          within_category_order: withinOrder,
          randomization_mode: randomization,
          exploration_percent: explorationPercent,
          new_limit: newLimit === "" ? null : Number(newLimit),
          review_limit: reviewLimit === "" ? null : Number(reviewLimit),
        },
        ...(weighted
          ? {
              weight_profile_id: profileId || null,
              weights: Object.fromEntries(
                includedDecks.map(([deck, value]) => [
                  deck,
                  Math.round(value * 10),
                ]),
              ),
            }
          : {}),
      });
      setActive(state);
      setMessage(
        `Started a ${filtered ? "filtered" : weighted ? "weighted" : "bounded"} set with ${state.counts.planned} planned cards.`,
      );
      events.emit("session.started", { sessionId: state.session.session_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start the set.");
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
      setError(caught instanceof Error ? caught.message : "Could not end the set.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="browser-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <h1>Start a session</h1>
        <p>
          Compose a set from a scope, optional deck weights, optional ahead fill,
          and an optional target. Starting a set pauses the running one instead of
          ending it.
        </p>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      {active ? (
        <div className={styles.active}>
          <strong>Running set</strong>
          <span>
            {active.counts.remaining} remaining · {active.counts.reviewed} reviewed ·{" "}
            {active.counts.skipped} skipped
          </span>
          <button className={styles.danger} type="button" onClick={endActive} disabled={busy}>
            End running set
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
          <legend>Set</legend>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={filtered}
              onChange={(event) => {
                setFiltered(event.target.checked);
                if (event.target.checked) {
                  // ADR 0016: a filtered set skips new cards unless the user
                  // explicitly includes them.
                  setIncludeNew(false);
                  setAllowAhead(false);
                  setStartAhead(false);
                }
              }}
            />
            Filtered set (every matching card, due or not)
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={includeNew}
              onChange={(event) => setIncludeNew(event.target.checked)}
            />
            Include new cards
          </label>
          <label>
            Target cards (optional)
            <input
              type="number"
              min={1}
              placeholder="no target"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={weighted}
              onChange={(event) => setWeighted(event.target.checked)}
            />
            Allocate by deck weights
          </label>
        </fieldset>

        {weighted ? (
          <fieldset>
            <legend>Weights</legend>
            <label>
              Saved profile
              <select value={profileId} onChange={(event) => applyProfile(event.target.value)}>
                <option value="">None (set weights below)</option>
                {profiles.map((profile) => (
                  <option key={profile.profile_id} value={profile.profile_id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
            <table className={styles.weights}>
              <thead>
                <tr>
                  <th>Use</th>
                  <th>Deck</th>
                  <th>Weight</th>
                </tr>
              </thead>
              <tbody>
                {decks.map((deck) => {
                  const value = weights[deck.deck_id];
                  return (
                    <tr key={deck.deck_id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Weight ${deck.name}`}
                          checked={value !== undefined}
                          onChange={(event) =>
                            toggleDeckWeight(deck.deck_id, event.target.checked)
                          }
                        />
                      </td>
                      <td>{deck.name}</td>
                      <td>
                        <NumberInput
                          aria-label={`Weight value ${deck.name}`}
                          min={0}
                          max={100}
                          step={0.1}
                          disabled={value === undefined}
                          value={value ?? 100}
                          fallback={100}
                          onChange={(weight) =>
                            setWeights((current) => ({
                              ...current,
                              [deck.deck_id]: weight,
                            }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className={styles.hint}>
              A filtered set resolves weights over the top-level deck branches in
              the matched cards; a deck-only set uses the selected decks. NEW
              cards stay outside a weighted allocation, and learning cards are
              shown outside it.
            </p>
          </fieldset>
        ) : null}

        {!filtered ? (
          <fieldset>
            <legend>Ahead</legend>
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
              <NumberInput
                min={1}
                value={aheadHorizon}
                fallback={1}
                onChange={(value) => setAheadHorizon(value)}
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
          </fieldset>
        ) : null}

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
              <option value="importance_first">Importance first</option>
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
              <option value="off">Off (strict importance order)</option>
              <option value="within_band">Within-band shuffle</option>
              <option value="exploration">Exploration</option>
            </select>
          </label>
          <label>
            Exploration quota (%)
            <NumberInput
              min={0}
              max={100}
              value={explorationPercent}
              fallback={10}
              onChange={(value) => setExplorationPercent(value)}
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
            {busy ? "Starting…" : "Start set"}
          </button>
        </div>
      </form>
    </section>
  );
}
