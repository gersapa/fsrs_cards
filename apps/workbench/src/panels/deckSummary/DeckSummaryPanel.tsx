import type { DeckOut, PresetOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  buildDeckTree,
  rollUpDeckCounts,
  type DeckCount,
} from "../../shell/deckTreeBuilder";
import { deckPathLabel } from "../../shell/deckPath";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./DeckSummaryPanel.module.css";

function percent(value: number, total: number): string {
  if (total <= 0) {
    return "0%";
  }
  return `${Math.round((value / total) * 100)}%`;
}

function estimatedDays(count: number, perDay: number): number {
  if (count <= 0) {
    return 0;
  }
  if (perDay <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.ceil(count / perDay);
}

function formatDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DeckSummaryPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const deckId =
    instance.type === "deck-summary" ? instance.config.deckId ?? "" : "";
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [ownCounts, setOwnCounts] = useState<Map<string, DeckCount>>(
    new Map(),
  );
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [deckList, countList, presetList] = await Promise.all([
        client.listDecks(),
        client.getDeckCounts(),
        client.listPresets(),
      ]);
      setDecks(deckList);
      setOwnCounts(
        new Map(
          countList.map((row) => [
            row.deck_id,
            {
              new: row.new,
              learn: row.learn,
              due: row.due,
              total: row.total,
              mature: row.mature,
              young: row.young,
            },
          ]),
        ),
      );
      setPresets(presetList);
      setStatus("ready");
      setError(null);
    } catch (caught) {
      setStatus("error");
      setError(
        caught instanceof Error ? caught.message : "Could not load the deck.",
      );
    }
  }, [client]);

  useEffect(() => {
    void load();
    const offs = [
      events.on("review.submitted", () => void load()),
      events.on("session.ended", () => void load()),
      events.on("library.changed", () => void load()),
      events.on("decks.changed", () => void load()),
    ];
    return () => offs.forEach((off) => off());
  }, [events, load]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const deck = deckById.get(deckId);
  const counts = useMemo(() => {
    const rolled = rollUpDeckCounts(buildDeckTree(decks), ownCounts);
    return (
      rolled.get(deckId) ?? {
        new: 0,
        learn: 0,
        due: 0,
        total: 0,
        mature: 0,
        young: 0,
      }
    );
  }, [deckId, decks, ownCounts]);

  const preset = deck
    ? presets.find((candidate) => candidate.preset_id === deck.preset_id)
    : undefined;
  const daysNew = estimatedDays(counts.new, preset?.new_per_day ?? 0);
  const daysReview = estimatedDays(counts.due, preset?.reviews_per_day ?? 0);
  const days = Math.max(daysNew, daysReview);
  const doneIn = Number.isFinite(days)
    ? days === 0
      ? "Now"
      : `${days} day${days === 1 ? "" : "s"}`
    : "—";
  const doneOn = Number.isFinite(days)
    ? (() => {
        const date = new Date();
        date.setDate(date.getDate() + days);
        return formatDay(date);
      })()
    : "—";

  async function studyNow() {
    if (!deck) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const state = await client.startSession({
        mode: "normal",
        include_new: false,
        allow_ahead: false,
        start_ahead: false,
        ahead_horizon_days: 1,
        ahead_target_count: null,
        scope: {
          deck_ids: [deck.deck_id],
          include_subdecks: true,
          tag: null,
          group_id: null,
          card_ids: [],
          include_new: true,
        },
        settings: {
          category_order: "learning_review_new",
          within_category_order: "priority_first",
          randomization_mode: "within_band",
          exploration_percent: 10,
          new_limit: null,
          review_limit: null,
        },
      });
      events.emit("session.started", { sessionId: state.session.session_id });
      events.emit("review.requested", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not start the session.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") {
    return <p className={styles.hint}>Loading deck summary…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  if (!deck) {
    return <p className={styles.hint}>This deck no longer exists.</p>;
  }

  const rows = [
    {
      key: "new",
      label: "New",
      value: counts.new,
      className: styles.newColor,
    },
    {
      key: "learning",
      label: "Learning",
      value: counts.learn,
      className: styles.learnColor,
    },
    {
      key: "review",
      label: "Review",
      value: counts.due,
      className: styles.reviewColor,
    },
  ];
  const maturityRows = [
    {
      key: "mature",
      label: "Mature",
      value: counts.mature,
      className: styles.newColor,
    },
    {
      key: "young",
      label: "Young",
      value: counts.young,
      className: styles.newColor,
    },
  ];
  const historyRows = [
    {
      key: "learned",
      label: "Learned",
      value: counts.total - counts.new,
      className: styles.reviewColor,
    },
    {
      key: "unseen",
      label: "Unseen",
      value: counts.new,
      className: styles.learnColor,
    },
  ];

  return (
    <section className={styles.panel} data-testid="deck-summary-panel">
      <h1 className={styles.title}>{deckPathLabel(deck, deckById)}</h1>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.section}>
        {rows.map((row) => (
          <div key={row.key} className={styles.row}>
            <span className={styles.label}>{row.label}:</span>
            <span className={`${styles.value} ${row.className}`}>
              {row.value}
            </span>
            <span className={styles.percent}>
              {percent(row.value, counts.total)}
            </span>
          </div>
        ))}
      </div>
      <div className={styles.section}>
        {maturityRows.map((row) => (
          <div key={row.key} className={styles.row}>
            <span className={styles.label}>{row.label}:</span>
            <span className={`${styles.value} ${row.className}`}>
              {row.value}
            </span>
            <span className={styles.percent}>
              {percent(row.value, counts.total)}
            </span>
          </div>
        ))}
      </div>
      <div className={styles.section}>
        {historyRows.map((row) => (
          <div key={row.key} className={styles.row}>
            <span className={styles.label}>{row.label}:</span>
            <span className={`${styles.value} ${row.className}`}>
              {row.value}
            </span>
            <span className={styles.percent}>
              {percent(row.value, counts.total)}
            </span>
          </div>
        ))}
      </div>
      <div className={styles.section}>
        <div className={`${styles.row} ${styles.totalRow}`}>
          <span className={styles.label}>Total:</span>
          <span className={styles.value}>{counts.total}</span>
          <span className={styles.percent}>
            {percent(counts.total, counts.total)}
          </span>
        </div>
      </div>
      <div className={styles.section}>
        <div className={styles.timing}>
          <span className={styles.label}>Done in:</span>
          <span className={styles.value}>{doneIn}</span>
          <span className={styles.label}>on:</span>
          <span className={styles.value}>{doneOn}</span>
        </div>
      </div>
      <button
        type="button"
        className={styles.studyButton}
        onClick={() => void studyNow()}
        disabled={busy || counts.total === 0}
      >
        {busy ? "Starting…" : "Study Now"}
      </button>
    </section>
  );
}
