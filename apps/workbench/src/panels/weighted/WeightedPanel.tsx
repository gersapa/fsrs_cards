import type {
  DeckOut,
  SessionSettingsSchema,
  SessionStateOut,
  WeightProfileOut,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./WeightedPanel.module.css";

interface CoverageDeck {
  deck_id: string;
  weight_tenths: number;
  eligible: number;
  allocated: number;
  shortfall: number;
}

interface WeightedCoverage {
  requested_target: number;
  effective_target: number;
  allocated: number;
  unallocated: number;
  learning: number;
  decks: CoverageDeck[];
}

export function WeightedPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [profiles, setProfiles] = useState<WeightProfileOut[]>([]);
  const [target, setTarget] = useState(20);
  const [profileId, setProfileId] = useState("");
  const [profileName, setProfileName] = useState("Deck weights");
  const [weights, setWeights] = useState<Record<string, number | undefined>>({});
  const [withinOrder, setWithinOrder] =
    useState<SessionSettingsSchema["within_category_order"]>(
      "importance_first",
    );
  const [randomization, setRandomization] =
    useState<SessionSettingsSchema["randomization_mode"]>("within_band");
  const [explorationPercent, setExplorationPercent] = useState(10);
  const [allowAhead, setAllowAhead] = useState(false);
  const [startAhead, setStartAhead] = useState(false);
  const [aheadHorizon, setAheadHorizon] = useState(1);
  const [coverage, setCoverage] = useState<WeightedCoverage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.listWeightProfiles()])
      .then(([deckList, profileList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setProfiles(profileList);
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(caught instanceof Error ? caught.message : "Could not load decks.");
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  const deckNames = useMemo(
    () => Object.fromEntries(decks.map((deck) => [deck.deck_id, deck.name])),
    [decks],
  );

  const includedDecks = Object.entries(weights).filter(
    ([, value]) => value !== undefined,
  ) as Array<[string, number]>;

  function toggle(deckId: string, checked: boolean) {
    setWeights((current) => {
      const next = { ...current };
      if (checked) {
        next[deckId] = next[deckId] ?? 100;
      } else {
        delete next[deckId];
      }
      return next;
    });
    setCoverage(null);
  }

  function setWeight(deckId: string, value: number) {
    setWeights((current) => ({ ...current, [deckId]: value }));
    setCoverage(null);
  }

  function applyProfile(nextProfileId: string) {
    setProfileId(nextProfileId);
    const profile = profiles.find((item) => item.profile_id === nextProfileId);
    if (!profile) {
      setWeights({});
      return;
    }
    const next: Record<string, number | undefined> = {};
    for (const [deckId, tenths] of Object.entries(profile.weights)) {
      next[deckId] = tenths / 10;
    }
    setWeights(next);
    setCoverage(null);
  }

  function payloadWeights(): Record<string, number> {
    return Object.fromEntries(
      includedDecks.map(([deckId, value]) => [deckId, Math.round(value * 10)]),
    );
  }

  async function start() {
    setBusy(true);
    setError(null);
    setMessage(null);
    setCoverage(null);
    try {
      if (includedDecks.length === 0) {
        throw new Error("Select at least one deck.");
      }
      if (target < 1) {
        throw new Error("The target count must be at least 1.");
      }
      const state: SessionStateOut = await client.startSession({
        target_count: target,
        filtered: false,
        allow_ahead: allowAhead || startAhead,
        start_ahead: startAhead,
        ahead_horizon_days: aheadHorizon,
        scope: {
          deck_ids: includedDecks.map(([deckId]) => deckId),
          include_subdecks: true,
          card_ids: [],
          include_new: true,
        },
        weights: payloadWeights(),
        weight_profile_id: profileId || null,
        settings: {
          category_order: "learning_review_new",
          within_category_order: withinOrder,
          randomization_mode: randomization,
          exploration_percent: explorationPercent,
        },
      });
      const responseCoverage = state.session.coverage as unknown as WeightedCoverage;
      setCoverage(responseCoverage);
      setMessage(
        `Allocated ${responseCoverage.allocated} of ${responseCoverage.requested_target} requested cards; ${responseCoverage.learning} learning card(s) outside allocation.`,
      );
      events.emit("session.started", { sessionId: state.session.session_id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start the session.");
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile() {
    setBusy(true);
    try {
      if (includedDecks.length === 0) {
        throw new Error("Select at least one deck before saving a profile.");
      }
      await client.createWeightProfile({
        name: profileName,
        weights: payloadWeights(),
      });
      setProfiles(await client.listWeightProfiles());
      setMessage(`Saved weight profile ${profileName}.`);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="weighted-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <h1>
          Weighted review{" "}
          <HelpButton
            topic="review"
            subject="Weighted review"
            hint="Allocate a review target across decks with weights, then start the session."
          />
        </h1>
        <p>
          Due REVIEW cards only. NEW cards are excluded; learning cards appear outside the
          allocation and can make the session exceed the target.
        </p>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      <div className={styles.row}>
        <label>
          Target cards
          <input
            type="number"
            min={1}
            value={target}
            onChange={(event) => setTarget(Number(event.target.value))}
          />
        </label>
        <label>
          Saved profile
          <select value={profileId} onChange={(event) => applyProfile(event.target.value)}>
            <option value="">None</option>
            {profiles.map((profile) => (
              <option key={profile.profile_id} value={profile.profile_id}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Within deck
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
        <label>
          Randomization
          <select
            value={randomization}
            onChange={(event) =>
              setRandomization(
                event.target.value as SessionSettingsSchema["randomization_mode"],
              )
            }
          >
            <option value="off">Off</option>
            <option value="within_band">Within-band shuffle</option>
            <option value="exploration">Exploration</option>
          </select>
        </label>
        <label>
          Exploration %
          <input
            type="number"
            min={0}
            max={100}
            value={explorationPercent}
            onChange={(event) => setExplorationPercent(Number(event.target.value))}
          />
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
          Ahead
          <span className={styles.inlineCheck}>
            <input
              type="checkbox"
              checked={allowAhead}
              onChange={(event) => setAllowAhead(event.target.checked)}
            />
            allow after queue empties
          </span>
          <span className={styles.inlineCheck}>
            <input
              type="checkbox"
              checked={startAhead}
              onChange={(event) => setStartAhead(event.target.checked)}
            />
            fill remainder now
          </span>
        </label>
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Use</th>
            <th>Deck</th>
            <th>Weight (0–100)</th>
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
                    aria-label={`Include ${deck.name}`}
                    checked={value !== undefined}
                    onChange={(event) => toggle(deck.deck_id, event.target.checked)}
                  />
                </td>
                <td>{deck.name}</td>
                <td>
                  <input
                    type="number"
                    aria-label={`Weight ${deck.name}`}
                    min={0}
                    max={100}
                    step={0.1}
                    disabled={value === undefined}
                    value={value ?? 100}
                    onChange={(event) =>
                      setWeight(deck.deck_id, Number(event.target.value))
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className={styles.row}>
        <label>
          Save as profile
          <input
            value={profileName}
            onChange={(event) => setProfileName(event.target.value)}
          />
        </label>
        <button className={styles.ghost} type="button" onClick={() => void saveProfile()} disabled={busy}>
          Save profile
        </button>
      </div>

      <button className={styles.primary} type="button" onClick={() => void start()} disabled={busy}>
        {busy ? "Starting…" : "Start weighted session"}
      </button>

      {coverage ? (
        <section className={styles.coverage}>
          <h2>Allocation</h2>
          <p>
            Effective target {coverage.effective_target} · allocated {coverage.allocated} ·{" "}
            {coverage.unallocated} unallocated · {coverage.learning} learning outside
          </p>
          <ul>
            {coverage.decks.map((item) => (
              <li key={item.deck_id}>
                <span>{deckNames[item.deck_id] ?? item.deck_id}</span>
                <span>
                  weight {(item.weight_tenths / 10).toFixed(1)} · {item.allocated}/
                  {item.eligible}
                  {item.shortfall ? ` · ${item.shortfall} short` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
