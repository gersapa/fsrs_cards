import type {
  CardStatsOut,
  DeckOut,
  NoteOut,
  NoteTypeOut,
  PresetOut,
  PreviewOut,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from "react";

import { deckDisplayPath } from "../../shell/deckPath";
import { useServices } from "../../shell/PanelServicesContext";
import { profileStorage } from "../../shell/profileStorage";
import { buildReviewStats } from "./reviewStats";
import type { ReviewCardView } from "./reviewStream";
import styles from "./ReviewStatsSidebar.module.css";

const PERFORMANCE_OPEN_KEY = "fsrs-cards.review.stats.performance-open.v1";
const CARD_OPEN_KEY = "fsrs-cards.review.stats.card-open.v1";

function readDisclosure(key: string): boolean {
  try {
    return profileStorage()?.getItem(key) === "true";
  } catch {
    return false;
  }
}

function persistDisclosure(key: string, open: boolean): void {
  try {
    profileStorage()?.setItem(key, open ? "true" : "false");
  } catch {
    // Blocked storage must not break the review.
  }
}

export interface ReviewStatsSidebarProps {
  item: ReviewCardView;
  preview: PreviewOut | null;
  stats: CardStatsOut | null;
  note: NoteOut | null;
  decks: DeckOut[];
  paused: boolean;
}

/**
 * Always-on per-card statistics for the Review panel. Memory, Next, and
 * Repetitions stay visible; Performance and Card are remembered collapsibles.
 * History lives in the shell-owned ReviewHistoryDialog, not here.
 */
export function ReviewStatsSidebar({
  item,
  preview,
  stats,
  note,
  decks,
  paused,
}: ReviewStatsSidebarProps) {
  const { client } = useServices();
  const [performanceOpen, setPerformanceOpen] = useState(() =>
    readDisclosure(PERFORMANCE_OPEN_KEY),
  );
  const [cardOpen, setCardOpen] = useState(() => readDisclosure(CARD_OPEN_KEY));
  const [presets, setPresets] = useState<PresetOut[] | null>(null);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[] | null>(null);
  const labelsRequestedRef = useRef(false);

  useEffect(() => {
    if (!cardOpen || labelsRequestedRef.current) {
      return;
    }
    labelsRequestedRef.current = true;
    let cancelled = false;
    void Promise.all([client.listPresets(), client.listNoteTypes()])
      .then(([presetList, noteTypeList]) => {
        if (!cancelled) {
          setPresets(presetList);
          setNoteTypes(noteTypeList);
        }
      })
      .catch(() => {
        // The Card rows stay as em dashes; the rest of the sidebar is useful.
      });
    return () => {
      cancelled = true;
    };
  }, [cardOpen, client]);

  const view = useMemo(
    () => buildReviewStats(item, preview, stats),
    [item, preview, stats],
  );

  const deckLabel = useMemo(() => {
    if (note === null || decks.length === 0) {
      return "—";
    }
    const byId = new Map(decks.map((deck) => [deck.deck_id, deck]));
    const deck = byId.get(note.deck_id);
    return deck === undefined ? "—" : deckDisplayPath(deck, byId);
  }, [decks, note]);

  const presetName =
    presets?.find((preset) => preset.preset_id === item.presetId)?.name ?? "—";
  const noteType = noteTypes?.find(
    (entry) => entry.key === item.content.note_type,
  );
  const sortFieldName =
    noteType?.fields.find((field) => field.sort_field)?.name ?? "—";

  function onDisclosureToggle(
    setOpen: (open: boolean) => void,
    key: string,
  ) {
    return (event: SyntheticEvent<HTMLDetailsElement>) => {
      const open = event.currentTarget.open;
      setOpen(open);
      persistDisclosure(key, open);
    };
  }

  return (
    <div className={styles.root} data-testid="review-stats-sidebar">
      {paused ? (
        <p className={styles.paused} data-testid="review-paused-stats">
          Statistics for the card you just graded.
        </p>
      ) : null}

      <section className={styles.section}>
        <h2 className={styles.title}>Memory</h2>
        <div className={styles.heroGrid}>
          <div className={styles.hero}>
            <span className={styles.heroLabel}>Retrievability</span>
            <span
              className={styles.heroValue}
              data-testid="review-stat-retrievability"
            >
              {view.retrievabilityValue}
              <span className={styles.unit}>{view.retrievabilityUnit}</span>
            </span>
            <span className={styles.heroSub}>now</span>
          </div>
          <div className={styles.hero}>
            <span className={styles.heroLabel}>Stability</span>
            <span
              className={styles.heroValue}
              data-testid="review-stat-stability"
            >
              {view.stability}
            </span>
            <span className={styles.heroSub}>at 90% retrievability</span>
          </div>
        </div>
        <dl className={styles.facts}>
          <div>
            <dt>Difficulty</dt>
            <dd>{view.difficulty}</dd>
          </div>
          <div>
            <dt>Desired retention</dt>
            <dd>{view.desiredRetention}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.section}>
        <h2 className={styles.title}>Next</h2>
        <dl className={styles.facts}>
          <div>
            <dt>Due</dt>
            <dd data-testid="review-stat-due">{view.due}</dd>
          </div>
          <div>
            <dt>Interval</dt>
            <dd data-testid="review-stat-interval">{view.interval}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.section}>
        <h2 className={styles.title}>Repetitions</h2>
        <div className={styles.countGrid}>
          <div className={styles.countCell}>
            <span className={styles.countN} data-testid="review-stat-reviews">
              {view.reviews}
            </span>
            <span className={styles.countL}>Reviews</span>
          </div>
          <div className={styles.countCell}>
            <span className={styles.countN}>{view.lapses}</span>
            <span className={styles.countL}>Lapses</span>
          </div>
          <div className={styles.countCell}>
            <span className={styles.countN} data-testid="review-stat-reps">
              {view.reps}
            </span>
            <span className={styles.countL}>Reps</span>
          </div>
          <div className={styles.countCell}>
            <span className={styles.countN}>{view.postponed}</span>
            <span className={styles.countL}>Postponed</span>
          </div>
        </div>
      </section>

      <details
        className={styles.details}
        data-testid="review-stats-performance"
        open={performanceOpen}
        onToggle={onDisclosureToggle(setPerformanceOpen, PERFORMANCE_OPEN_KEY)}
      >
        <summary>Performance</summary>
        <div className={styles.detailsBody}>
          <dl className={styles.facts}>
            <div>
              <dt>Correct</dt>
              <dd>{view.correct}</dd>
            </div>
            <div>
              <dt>Average</dt>
              <dd>{view.average}</dd>
            </div>
            <div>
              <dt>Fastest</dt>
              <dd>{view.fastest}</dd>
            </div>
            <div>
              <dt>Slowest</dt>
              <dd>{view.slowest}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{view.total}</dd>
            </div>
          </dl>
          <p className={styles.note}>{view.measuredNote}</p>
        </div>
      </details>

      <details
        className={styles.details}
        data-testid="review-stats-card"
        open={cardOpen}
        onToggle={onDisclosureToggle(setCardOpen, CARD_OPEN_KEY)}
      >
        <summary>Card</summary>
        <div className={styles.detailsBody}>
          <dl className={styles.facts}>
            <div>
              <dt>Note type</dt>
              <dd>{item.content.note_type_name}</dd>
            </div>
            <div>
              <dt>Card type</dt>
              <dd>{item.content.template_name}</dd>
            </div>
            <div>
              <dt>Deck</dt>
              <dd title={deckLabel}>{deckLabel}</dd>
            </div>
            <div>
              <dt>Preset</dt>
              <dd>{presetName}</dd>
            </div>
            <div>
              <dt>Sort field</dt>
              <dd>{sortFieldName}</dd>
            </div>
            <div>
              <dt>Card ID</dt>
              <dd className={styles.mono} title={item.cardId}>
                {item.cardId}
              </dd>
            </div>
            <div>
              <dt>Note ID</dt>
              <dd className={styles.mono} title={item.content.note_id}>
                {item.content.note_id}
              </dd>
            </div>
          </dl>
        </div>
      </details>
    </div>
  );
}
