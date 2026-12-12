import type { DeckOut, GraphicsStatsOut } from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import {
  defaultStatisticsOrder,
  loadActiveStatisticsTab,
  loadStatisticsOrder,
  loadStatisticsVisibility,
  saveActiveStatisticsTab,
  saveStatisticsOrder,
  STATISTICS_GRAPH_LABELS,
  STATISTICS_TABS,
  type StatisticsGraphId,
  type StatisticsGraphOrder,
  type StatisticsTabId,
} from "../../shell/statisticsPreferences";
import type { PanelProps } from "../../shell/types";
import {
  BarChart,
  CalendarHeatmap,
  ChartLegend,
  PieChart,
} from "../../charts/charts";
import styles from "./GraphicsStatisticsPanel.module.css";

type Report = GraphicsStatsOut;
type Controls = {
  history: "12m" | "all";
  futureWindow: "1m" | "3m" | "1y" | "all";
  includeBacklog: boolean;
  reviewsWindow: "1m" | "3m" | "1y" | "all";
  reviewsMeasure: "count" | "time";
  intervalsRange: "1m" | "50" | "95" | "all";
  stabilityRange: "1m" | "50" | "95" | "all";
  hourlyWindow: "1m" | "3m" | "1y";
  buttonsWindow: "1m" | "3m" | "1y";
  addedWindow: "1m" | "3m" | "1y" | "all";
};

const DEFAULT_CONTROLS: Controls = {
  history: "12m",
  futureWindow: "1m",
  includeBacklog: true,
  reviewsWindow: "1m",
  reviewsMeasure: "count",
  intervalsRange: "95",
  stabilityRange: "95",
  hourlyWindow: "1y",
  buttonsWindow: "1y",
  addedWindow: "1m",
};

const BAR_COLORS = {
  blue: "var(--chart-blue)",
  green: "var(--chart-green)",
  greenSoft: "var(--chart-green-soft)",
  yellow: "var(--chart-yellow)",
  orange: "var(--chart-orange)",
  red: "var(--chart-red)",
  redSoft: "var(--chart-red-soft)",
  teal: "var(--chart-teal)",
  purple: "var(--chart-purple)",
  muted: "var(--chart-muted)",
};

const DIFFICULTY_COLORS = [
  BAR_COLORS.green,
  BAR_COLORS.green,
  BAR_COLORS.greenSoft,
  BAR_COLORS.greenSoft,
  BAR_COLORS.yellow,
  BAR_COLORS.yellow,
  BAR_COLORS.orange,
  BAR_COLORS.orange,
  BAR_COLORS.red,
  BAR_COLORS.red,
];

const RETRIEVABILITY_COLORS = [
  BAR_COLORS.red,
  BAR_COLORS.red,
  BAR_COLORS.redSoft,
  BAR_COLORS.orange,
  BAR_COLORS.orange,
  BAR_COLORS.yellow,
  BAR_COLORS.yellow,
  BAR_COLORS.greenSoft,
  BAR_COLORS.greenSoft,
  BAR_COLORS.green,
];

const WINDOW_OPTIONS = [
  { value: "1m", label: "1 month" },
  { value: "3m", label: "3 months" },
  { value: "1y", label: "1 year" },
  { value: "all", label: "all" },
] as const;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function percent(value: number | null): string {
  return value === null ? "N/A" : `${(value * 100).toFixed(1)}%`;
}

function percentValue(value: number): string {
  return `${value.toFixed(1)}%`;
}

function minutes(ms: number): string {
  if (ms <= 0) {
    return "0 min";
  }
  const value = ms / 60000;
  return value < 10 ? `${value.toFixed(1)} min` : `${Math.round(value)} min`;
}

function number(value: number): string {
  return Math.round(value).toLocaleString();
}

function plural(value: number, one: string, many: string): string {
  return `${number(value)} ${value === 1 ? one : many}`;
}

function dayLabel(value: string): string {
  const parts = value.split("-").map(Number);
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return `${MONTH_LABELS[month - 1] ?? ""} ${day}`;
}

function RadioGroup<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className={styles.radioGroup} role="radiogroup" aria-label={name}>
      {options.map((option) => (
        <label key={option.value} className={styles.radio}>
          <input
            type="radio"
            name={name}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

function CheckBox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className={styles.checkbox}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function GraphCard({
  id,
  title,
  description,
  controls,
  footer,
  empty,
  emptyText,
  help,
  hideHeader,
  children,
}: {
  id: StatisticsGraphId;
  title: string;
  description?: string;
  controls?: ReactNode;
  footer?: ReactNode;
  empty?: boolean;
  emptyText?: string;
  help?: ReactNode;
  hideHeader?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={styles.card}
      data-testid={`graph-${id}`}
      aria-label={title}
    >
      {hideHeader ? null : (
        <header className={styles.cardHeader}>
          <h2>{title}</h2>
          {help}
        </header>
      )}
      <div className={styles.cardMeta}>
        {description ? <p className={styles.description}>{description}</p> : null}
        {controls ? <div className={styles.controls}>{controls}</div> : null}
      </div>
      <div className={`${styles.cardBody} ${empty ? styles.emptyBody : ""}`}>
        {empty ? <span className={styles.empty}>{emptyText ?? "NO DATA"}</span> : children}
      </div>
      <div className={styles.footer}>{footer}</div>
    </section>
  );
}

/**
 * The search field owns its draft so typing does not re-render the report and
 * every chart on each keystroke; only submitting (or an external reset) updates
 * the applied search.
 */
function StatisticsSearch({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (value: string) => void;
}) {
  const [draft, setDraft] = useState(search);
  useEffect(() => {
    setDraft(search);
  }, [search]);
  return (
    <form
      className={styles.searchForm}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <label className={styles.searchLabel}>
        <span>Search</span>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Search cards…"
          aria-label="Search cards in statistics"
        />
      </label>
      <button className={styles.ghost} type="submit">
        Search
      </button>
      {search ? (
        <button
          className={styles.ghost}
          type="button"
          onClick={() => {
            setDraft("");
            onSearch("");
          }}
        >
          Clear
        </button>
      ) : null}
    </form>
  );
}

export function GraphicsStatisticsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [report, setReport] = useState<Report | null>(null);
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [deckId, setDeckId] = useState("");
  const [search, setSearch] = useState("");
  const [controls, setControls] = useState<Controls>(DEFAULT_CONTROLS);
  const [calendarYear, setCalendarYear] = useState<number | null>(null);
  const [retentionFocus, setRetentionFocus] = useState<"young" | "mature" | "all">(
    "all",
  );
  const [visible, setVisible] = useState(() => loadStatisticsVisibility());
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTabId, setActiveTabId] = useState<StatisticsTabId>(() =>
    loadActiveStatisticsTab(),
  );
  const [graphOrder, setGraphOrder] = useState<StatisticsGraphOrder>(() =>
    loadStatisticsOrder(),
  );
  const [draggedId, setDraggedId] = useState<StatisticsGraphId | null>(null);
  const [dragOverId, setDragOverId] = useState<StatisticsGraphId | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const result = await client.getGraphicsStats({
        deckId: deckId || null,
        search,
        history: controls.history,
        futureWindow: controls.futureWindow,
        includeBacklog: controls.includeBacklog,
        reviewsWindow: controls.reviewsWindow,
        reviewsMeasure: controls.reviewsMeasure,
        intervalsRange: controls.intervalsRange,
        stabilityRange: controls.stabilityRange,
        hourlyWindow: controls.hourlyWindow,
        buttonsWindow: controls.buttonsWindow,
        addedWindow: controls.addedWindow,
      });
      setReport(result);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load statistics.",
      );
    } finally {
      setBusy(false);
    }
  }, [client, controls, deckId, search]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void client
      .listDecks()
      .then(setDecks)
      .catch(() => setDecks([]));
  }, [client]);

  useEffect(() => {
    const offVisibility = events.on("statistics.visibilityChanged", () => {
      setVisible(loadStatisticsVisibility());
    });
    const offReview = events.on("review.submitted", () => {
      void load();
    });
    const offUndo = events.on("review.undone", () => {
      void load();
    });
    const offEnded = events.on("session.ended", () => {
      void load();
    });
    const offLibrary = events.on("library.changed", () => {
      void load();
    });
    const offCards = events.on("cards.changed", () => {
      void load();
    });
    const offSettings = events.on("settings.changed", () => {
      void load();
    });
    return () => {
      offVisibility();
      offReview();
      offUndo();
      offEnded();
      offLibrary();
      offCards();
      offSettings();
    };
  }, [events, load]);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const reportYear = report ? Number(report.today.slice(0, 4)) : new Date().getFullYear();
  const years = report?.calendar.years ?? [reportYear];
  const activeYear = calendarYear ?? reportYear;
  const yearIndex = Math.max(0, years.indexOf(activeYear));
  const activeTab =
    STATISTICS_TABS.find((tab) => tab.id === activeTabId) ?? STATISTICS_TABS[0]!;
  const tabOrder = graphOrder[activeTab.id] ?? [...activeTab.graphIds];
  const visibleInTab = tabOrder.filter((id) => visible.has(id));
  const activeSet = new Set(visibleInTab);
  // Retrievability is usually concentrated near 100%, so show only the bins
  // between the lowest and highest populated one instead of an empty 0-100% axis.
  const retrievabilityBins = (() => {
    const bins = report?.card_retrievability.bins ?? [];
    const first = bins.findIndex((bin) => bin.count > 0);
    if (first === -1) {
      return bins;
    }
    let last = bins.length - 1;
    while (last > first && bins[last]?.count === 0) {
      last -= 1;
    }
    return bins.slice(first, last + 1);
  })();
  const gridClass =
    visibleInTab.length === 1 ? styles.gridOne : styles.gridThree;

  function update<K extends keyof Controls>(key: K, value: Controls[K]) {
    setControls((current) => ({ ...current, [key]: value }));
  }

  function selectTab(tab: StatisticsTabId) {
    setActiveTabId(tab);
    saveActiveStatisticsTab(tab);
    setDraggedId(null);
    setDragOverId(null);
  }

  function commitVisibleOrder(nextVisible: StatisticsGraphId[]) {
    const full = graphOrder[activeTab.id] ?? [...activeTab.graphIds];
    let cursor = 0;
    const merged = full.map((id) => {
      if (!activeSet.has(id)) {
        return id;
      }
      const next = nextVisible[cursor];
      cursor += 1;
      return next ?? id;
    });
    const updated = { ...graphOrder, [activeTab.id]: merged };
    setGraphOrder(updated);
    saveStatisticsOrder(updated);
  }

  function moveGraph(dragged: StatisticsGraphId, target: StatisticsGraphId | null) {
    if (dragged === target) {
      return;
    }
    const list = visibleInTab.filter((id) => id !== dragged);
    const found = target === null ? -1 : list.indexOf(target);
    const index = found < 0 ? list.length : found;
    list.splice(index, 0, dragged);
    commitVisibleOrder(list);
  }

  function moveGraphBy(id: StatisticsGraphId, delta: number) {
    const current = visibleInTab.indexOf(id);
    const target = current + delta;
    if (current < 0 || target < 0 || target >= visibleInTab.length) {
      return;
    }
    const next = [...visibleInTab];
    const [moved] = next.splice(current, 1);
    if (!moved) {
      return;
    }
    next.splice(target, 0, moved);
    commitVisibleOrder(next);
  }

  function resetGraphOrder() {
    const defaults = defaultStatisticsOrder();
    setGraphOrder(defaults);
    saveStatisticsOrder(defaults);
  }

  function slot(id: StatisticsGraphId, node: ReactNode) {
    return (
      <div
        key={id}
        className={`${styles.graphSlot} ${
          dragOverId === id ? styles.graphSlotOver : ""
        }`}
        style={{ order: visibleInTab.indexOf(id) }}
        data-testid={`graph-slot-${id}`}
        onDragOver={(event) => {
          if (draggedId !== null && draggedId !== id) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setDragOverId(id);
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragOverId(null);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (draggedId !== null) {
            moveGraph(draggedId, id);
          }
          setDraggedId(null);
          setDragOverId(null);
        }}
      >
        {visibleInTab.length > 1 ? (
          <button
            type="button"
            className={styles.dragGrip}
            draggable
            aria-label={`Move ${STATISTICS_GRAPH_LABELS[id]}`}
            title="Drag to reorder. Alt+Left/Right also moves it."
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", id);
              setDraggedId(id);
              const slotElement = event.currentTarget.parentElement;
              if (slotElement) {
                event.dataTransfer.setDragImage(slotElement, 18, 18);
              }
            }}
            onDragEnd={() => {
              setDraggedId(null);
              setDragOverId(null);
            }}
            onKeyDown={(event) => {
              if (
                event.altKey &&
                (event.key === "ArrowLeft" || event.key === "ArrowRight")
              ) {
                event.preventDefault();
                moveGraphBy(id, event.key === "ArrowLeft" ? -1 : 1);
              }
            }}
          >
            ⠿
          </button>
        ) : null}
        {node}
      </div>
    );
  }

  const hiddenAll = visible.size === 0;

  return (
    <section
      className={styles.panel}
      data-testid="graphics-statistics-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1>Statistics</h1>
          <div className={styles.headerActions}>
            <HelpButton
              topic="graphics-statistics"
              hint="Deck scope, search, history range, and each graph's own controls."
              subject="graphics statistics"
            />
            <div className={styles.menuWrap}>
              <button
                className={styles.iconButton}
                type="button"
                aria-label="Statistics options"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                ⋯
              </button>
              {menuOpen ? (
                <div className={styles.menu} role="menu">
                  <button
                    className={styles.menuItem}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void load();
                    }}
                  >
                    Refresh
                  </button>
                  <button
                    className={styles.menuItem}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setControls(DEFAULT_CONTROLS);
                      setCalendarYear(null);
                      setRetentionFocus("all");
                      setDeckId("");
                      setSearch("");
                    }}
                  >
                    Reset graph options
                  </button>
                  <button
                    className={styles.menuItem}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      resetGraphOrder();
                    }}
                  >
                    Reset graph order
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <div className={styles.toolbar}>
          <label className={styles.scope}>
            <span>Deck</span>
            <select value={deckId} onChange={(event) => setDeckId(event.target.value)}>
              <option value="">Collection (all decks)</option>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
          </label>
          <StatisticsSearch search={search} onSearch={setSearch} />
          <div className={styles.historyGroup}>
            <span className={styles.controlLabel}>History</span>
            <RadioGroup
              name="Statistics history"
              value={controls.history}
              options={[
                { value: "12m", label: "last 12 months" },
                { value: "all", label: "all history" },
              ]}
              onChange={(value) => update("history", value)}
            />
          </div>
        </div>
        {search ? (
          <p className={styles.activeSearch}>
            Searching for <strong>{search}</strong>
          </p>
        ) : null}
        {busy && report ? <p className={styles.busy}>Updating…</p> : null}
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {report === null && busy ? <p className={styles.busy}>Loading statistics…</p> : null}

      {report ? (
        <>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Statistics sections"
          >
            {STATISTICS_TABS.map((tab) => {
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`statistics-tab-${tab.id}`}
                  aria-controls={`statistics-tabpanel-${tab.id}`}
                  aria-selected={activeTab.id === tab.id}
                  className={`${styles.tab} ${
                    activeTab.id === tab.id ? styles.tabActive : ""
                  }`}
                  data-testid={`statistics-tab-${tab.id}`}
                  onClick={() => selectTab(tab.id)}
                >
                  {tab.title}
                </button>
              );
            })}
          </div>
          <p className={styles.tabDescription}>{activeTab.description}</p>
          {hiddenAll ? (
            <p className={styles.hiddenAll}>
              Every graph is hidden. Turn graphs back on in Settings → Statistics.
            </p>
          ) : visibleInTab.length === 0 ? (
            <p className={styles.hiddenAll}>
              No graphs are visible on this tab. Turn them back on in Settings →
              Statistics.
            </p>
          ) : (
            <div
              className={`${styles.grid} ${gridClass}`}
              role="tabpanel"
              id={`statistics-tabpanel-${activeTab.id}`}
              aria-labelledby={`statistics-tab-${activeTab.id}`}
              data-testid={`statistics-tabpanel-${activeTab.id}`}
            >
          {activeSet.has("today") ? slot("today", (
            <GraphCard
              id="today"
              title="Today"
              description="Reviews answered today by card stage."
              empty={report.today_stats.total === 0}
              emptyText="No cards have been studied today."
              footer={
                report.today_stats.total > 0
                  ? `${plural(report.today_stats.total, "review", "reviews")} · ${minutes(report.today_stats.time_ms)}`
                  : null
              }
            >
              <BarChart
                labels={report.today_stats.categories.map((entry) => entry.label)}
                series={[
                  {
                    label: "Reviews",
                    color: BAR_COLORS.blue,
                    values: report.today_stats.categories.map((entry) => entry.count),
                  },
                ]}
                height={170}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("future-due") ? slot("future-due", (
            <FutureDueCard report={report} controls={controls} update={update} />
          )) : null}

          {activeSet.has("calendar") ? slot("calendar", (
            <GraphCard
              id="calendar"
              title="Calendar"
              hideHeader
              footer={
                <span>
                  Reviews completed on each day of the year {activeYear}
                </span>
              }
              controls={
                <div className={styles.yearNav}>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Previous year"
                    onClick={() => {
                      const next = years[Math.max(0, yearIndex - 1)] ?? activeYear;
                      setCalendarYear(next);
                    }}
                    disabled={yearIndex <= 0}
                  >
                    ‹
                  </button>
                  <span>{activeYear}</span>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Next year"
                    onClick={() => {
                      const next =
                        years[Math.min(years.length - 1, yearIndex + 1)] ?? activeYear;
                      setCalendarYear(next);
                    }}
                    disabled={yearIndex >= years.length - 1}
                  >
                    ›
                  </button>
                </div>
              }
            >
              <CalendarHeatmap
                year={activeYear}
                days={report.calendar.days}
                maxCount={report.calendar.max_count}
                large={visibleInTab.length === 1}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("reviews") ? slot("reviews", (
            <GraphCard
              id="reviews"
              title="Reviews"
              description="The number of questions you have answered."
              controls={
                <div className={styles.controlStack}>
                  <CheckBox
                    label="Time"
                    checked={controls.reviewsMeasure === "time"}
                    onChange={(checked) =>
                      update("reviewsMeasure", checked ? "time" : "count")
                    }
                  />
                  <RadioGroup
                    name="Reviews range"
                    value={controls.reviewsWindow}
                    options={WINDOW_OPTIONS}
                    onChange={(value) => update("reviewsWindow", value)}
                  />
                </div>
              }
              empty={report.reviews.total_reviews === 0}
              footer={
                report.reviews.total_reviews > 0 ? (
                  <>
                    <span>{plural(report.reviews.total_reviews, "review", "reviews")}</span>
                    <span>{minutes(report.reviews.total_time_ms)}</span>
                  </>
                ) : null
              }
            >
              <BarChart
                labels={report.reviews.buckets.map((bucket) => bucket.label)}
                series={[
                  {
                    label: controls.reviewsMeasure === "time" ? "Minutes" : "Reviews",
                    color: BAR_COLORS.blue,
                    values: report.reviews.buckets.map((bucket) =>
                      controls.reviewsMeasure === "time"
                        ? Math.round(bucket.time_ms / 60000)
                        : bucket.reviews,
                    ),
                  },
                ]}
                height={170}
                labelEvery={Math.max(1, Math.ceil(report.reviews.buckets.length / 8))}
                formatValue={(value) => `${Math.round(value)}`}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("card-counts")
            ? slot("card-counts", <CardCountsCard report={report} />)
            : null}

          {activeSet.has("review-intervals") ? slot("review-intervals", (
            <HistogramCard
              id="review-intervals"
              title="Review Intervals"
              description="Delays until review cards are shown again."
              distribution={report.review_intervals}
              range={controls.intervalsRange}
              onRangeChange={(value) => update("intervalsRange", value)}
              footer={
                report.review_intervals.total > 0
                  ? `Median interval: ${report.review_intervals.median.toFixed(0)} days`
                  : null
              }
              labelsAsPercent={false}
            />
          )) : null}

          {activeSet.has("card-stability") ? slot("card-stability", (
            <HistogramCard
              id="card-stability"
              title="Card Stability"
              description="The delay at which retrievability falls to 90%."
              distribution={report.card_stability}
              range={controls.stabilityRange}
              onRangeChange={(value) => update("stabilityRange", value)}
              footer={
                report.card_stability.total > 0
                  ? `Median stability: ${report.card_stability.median.toFixed(1)} days`
                  : null
              }
              labelsAsPercent={false}
            />
          )) : null}

          {activeSet.has("card-difficulty") ? slot("card-difficulty", (
            <GraphCard
              id="card-difficulty"
              title="Card Difficulty"
              description="The higher the difficulty, the slower stability will increase."
              empty={report.card_difficulty.total === 0}
              footer={
                report.card_difficulty.total > 0
                  ? `Median difficulty: ${report.card_difficulty.median.toFixed(0)}%`
                  : null
              }
            >
              <BarChart
                labels={report.card_difficulty.bins.map(
                  (bin) => `${Math.round(bin.low * 10)}%`,
                )}
                colors={report.card_difficulty.bins.map(
                  (_bin, index) => DIFFICULTY_COLORS[index] ?? BAR_COLORS.green,
                )}
                series={[
                  {
                    label: "Cards",
                    color: BAR_COLORS.blue,
                    values: report.card_difficulty.bins.map((bin) => bin.count),
                  },
                ]}
                height={170}
                labelEvery={2}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("card-retrievability") ? slot("card-retrievability", (
            <GraphCard
              id="card-retrievability"
              title="Card Retrievability"
              description="The probability of recalling a card today."
              empty={report.card_retrievability.cards === 0}
              footer={
                report.card_retrievability.cards > 0 ? (
                  <>
                    <span>
                      Average retrievability:{" "}
                      {report.card_retrievability.average.toFixed(0)}%
                    </span>
                    <span>
                      Estimated total knowledge:{" "}
                      {number(report.card_retrievability.estimated_knowledge)} cards /{" "}
                      {number(report.card_retrievability.notes)} notes
                    </span>
                  </>
                ) : null
              }
            >
              <BarChart
                labels={retrievabilityBins.map(
                  (bin) => `${Math.round(bin.low)}%`,
                )}
                colors={retrievabilityBins.map(
                  (bin) =>
                    RETRIEVABILITY_COLORS[
                      Math.min(
                        RETRIEVABILITY_COLORS.length - 1,
                        Math.floor(
                          (bin.low / 100) * RETRIEVABILITY_COLORS.length,
                        ),
                      )
                    ] ?? BAR_COLORS.green,
                )}
                series={[
                  {
                    label: "Cards",
                    color: BAR_COLORS.green,
                    values: retrievabilityBins.map((bin) => bin.count),
                  },
                ]}
                height={170}
                labelEvery={Math.max(1, Math.ceil(retrievabilityBins.length / 5))}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("retention") ? slot("retention", (
            <GraphCard
              id="retention"
              title="Retention"
              description="Pass rate of cards in the Review state at least one study day after their previous review."
              footer={
                <span>
                  Young &lt; 21 days · Mature ≥ 21 days · learning, relearning, and same-day reviews excluded
                </span>
              }
              help={
                <HelpButton
                  topic="graphics-statistics"
                  hint="Pass rate is the share of reviews rated Hard, Good, or Easy. Only cards in the Review state, at least one study day after their previous review, are counted."
                  subject="retention"
                />
              }
              controls={
                <RadioGroup
                  name="Retention card age"
                  value={retentionFocus}
                  options={[
                    { value: "young", label: "Young" },
                    { value: "mature", label: "Mature" },
                    { value: "all", label: "All" },
                  ]}
                  onChange={setRetentionFocus}
                />
              }
            >
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th />
                    <th className={retentionFocus === "young" ? styles.focused : ""}>
                      Young
                    </th>
                    <th className={retentionFocus === "mature" ? styles.focused : ""}>
                      Mature
                    </th>
                    <th className={retentionFocus === "all" ? styles.focused : ""}>
                      Total
                    </th>
                    <th>Reviews</th>
                  </tr>
                </thead>
                <tbody>
                  {report.retention.rows.map((row) => (
                    <tr key={row.period}>
                      <th scope="row">{row.period}</th>
                      <td>{percent(row.young)}</td>
                      <td>{percent(row.mature)}</td>
                      <td>{percent(row.total)}</td>
                      <td>{number(row.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </GraphCard>
          )) : null}

          {activeSet.has("hourly-breakdown") ? slot("hourly-breakdown", (
            <GraphCard
              id="hourly-breakdown"
              title="Hourly Breakdown"
              description="Review success rate for each hour of the day."
              controls={
                <RadioGroup
                  name="Hourly breakdown range"
                  value={controls.hourlyWindow}
                  options={[
                    { value: "1m", label: "1 month" },
                    { value: "3m", label: "3 months" },
                    { value: "1y", label: "1 year" },
                  ]}
                  onChange={(value) => update("hourlyWindow", value)}
                />
              }
              empty={report.hourly_breakdown.total === 0}
              footer={
                report.hourly_breakdown.total > 0 ? (
                  <>
                    <span>{plural(report.hourly_breakdown.total, "review", "reviews")}</span>
                    <span>
                      Success rate: {percent(report.hourly_breakdown.success_rate)}
                    </span>
                  </>
                ) : null
              }
            >
              <BarChart
                labels={report.hourly_breakdown.points.map((point) => `${point.hour}`)}
                series={[
                  {
                    label: "Reviews",
                    color: BAR_COLORS.blue,
                    values: report.hourly_breakdown.points.map(
                      (point) => point.reviews,
                    ),
                  },
                ]}
                overlay={report.hourly_breakdown.points.map(
                  (point) => (point.success_rate ?? 0) * 100,
                )}
                overlayMax={100}
                overlayLabel="Success rate"
                overlayTicks={["100%", "75%", "50%", "25%", "0%"]}
                height={170}
                labelEvery={6}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("answer-buttons") ? slot("answer-buttons", (
            <GraphCard
              id="answer-buttons"
              title="Answer Buttons"
              description="The number of times you have pressed each button."
              controls={
                <RadioGroup
                  name="Answer buttons range"
                  value={controls.buttonsWindow}
                  options={[
                    { value: "1m", label: "1 month" },
                    { value: "3m", label: "3 months" },
                    { value: "1y", label: "1 year" },
                  ]}
                  onChange={(value) => update("buttonsWindow", value)}
                />
              }
              empty={report.answer_buttons.total === 0}
              footer={
                report.answer_buttons.total > 0
                  ? plural(report.answer_buttons.total, "answer", "answers")
                  : null
              }
            >
              <BarChart
                labels={report.answer_buttons.categories.map(
                  (category) => category.label,
                )}
                series={[
                  {
                    label: "Again",
                    color: BAR_COLORS.red,
                    values: report.answer_buttons.categories.map(
                      (category) => category.again,
                    ),
                  },
                  {
                    label: "Hard",
                    color: BAR_COLORS.orange,
                    values: report.answer_buttons.categories.map(
                      (category) => category.hard,
                    ),
                  },
                  {
                    label: "Good",
                    color: BAR_COLORS.green,
                    values: report.answer_buttons.categories.map(
                      (category) => category.good,
                    ),
                  },
                  {
                    label: "Easy",
                    color: BAR_COLORS.greenSoft,
                    values: report.answer_buttons.categories.map(
                      (category) => category.easy,
                    ),
                  },
                ]}
                height={170}
              />
              <ChartLegend
                direction="row"
                items={[
                  { label: "Again", color: BAR_COLORS.red },
                  { label: "Hard", color: BAR_COLORS.orange },
                  { label: "Good", color: BAR_COLORS.green },
                  { label: "Easy", color: BAR_COLORS.greenSoft },
                ]}
              />
            </GraphCard>
          )) : null}

          {activeSet.has("added") ? slot("added", (
            <GraphCard
              id="added"
              title="Added"
              description="The number of new cards you have added."
              controls={
                <RadioGroup
                  name="Added range"
                  value={controls.addedWindow}
                  options={WINDOW_OPTIONS}
                  onChange={(value) => update("addedWindow", value)}
                />
              }
              empty={report.added.total === 0}
              footer={
                report.added.total > 0
                  ? `${plural(report.added.total, "card", "cards")} added`
                  : null
              }
            >
              <BarChart
                labels={report.added.buckets.map((bucket) => bucket.label)}
                series={[
                  {
                    label: "Cards",
                    color: BAR_COLORS.blue,
                    values: report.added.buckets.map((bucket) => bucket.count),
                  },
                ]}
                height={170}
                labelEvery={Math.max(1, Math.ceil(report.added.buckets.length / 8))}
              />
            </GraphCard>
          )) : null}
              {draggedId ? (
                <div
                  className={styles.endDrop}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOverId(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (draggedId !== null) {
                      moveGraph(draggedId, null);
                    }
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                >
                  Drop here to move to the end
                </div>
              ) : null}
            </div>
          )}
        </>
      ) : null}

      {report && visible.size > 0 ? (
        <p className={styles.footnote}>
          Showing {visible.size} of {Object.keys(STATISTICS_GRAPH_LABELS).length}{" "}
          graphs across {STATISTICS_TABS.length} tabs. Drag a graph by its grip
          to reorder it; choose which graphs appear in Settings → Statistics.
        </p>
      ) : null}
    </section>
  );
}

function FutureDueCard({
  report,
  controls,
  update,
}: {
  report: Report;
  controls: Controls;
  update: <K extends keyof Controls>(key: K, value: Controls[K]) => void;
}) {
  const points: Array<{ label: string; count: number; cumulative: number }> = [];
  let cumulative = 0;
  if (controls.includeBacklog && report.future_due.backlog > 0) {
    cumulative = report.future_due.backlog;
    points.push({
      label: "backlog",
      count: report.future_due.backlog,
      cumulative,
    });
  }
  for (const entry of report.future_due.days) {
    cumulative += entry.count;
    points.push({
      label: dayLabel(entry.day),
      count: entry.count,
      cumulative,
    });
  }
  const cumulativeMax = Math.max(1, ...points.map((point) => point.cumulative));
  return (
    <GraphCard
      id="future-due"
      title="Future Due"
      description="The number of reviews due in the future."
      controls={
        <div className={styles.controlStack}>
          <CheckBox
            label="Backlog"
            checked={controls.includeBacklog}
            onChange={(checked) => update("includeBacklog", checked)}
          />
          <RadioGroup
            name="Future due range"
            value={controls.futureWindow}
            options={WINDOW_OPTIONS}
            onChange={(value) => update("futureWindow", value)}
          />
        </div>
      }
      empty={points.length === 0}
      footer={
        points.length > 0 ? (
          <>
            <span>Total: {plural(report.future_due.total, "review", "reviews")}</span>
            <span>Average: {report.future_due.average.toFixed(1)} review/day</span>
            <span>Due tomorrow: {plural(report.future_due.due_tomorrow, "review", "reviews")}</span>
            <span>Daily load: {report.future_due.daily_load.toFixed(1)} reviews/day</span>
          </>
        ) : null
      }
    >
      <BarChart
        labels={points.map((point) => point.label)}
        series={[
          {
            label: "Due",
            color: BAR_COLORS.green,
            values: points.map((point) => point.count),
          },
        ]}
        overlay={points.map((point) => point.cumulative)}
        overlayMax={cumulativeMax}
        overlayLabel="Cumulative due"
        overlayTicks={[`${number(cumulativeMax)}`, "", "", "", "0"]}
        height={170}
        labelEvery={Math.max(1, Math.ceil(points.length / 8))}
      />
    </GraphCard>
  );
}

function CardCountsCard({ report }: { report: Report }) {
  const [separate, setSeparate] = useState(false);
  const colors: Record<string, string> = {
    new: "var(--state-new)",
    learning: "var(--state-learning)",
    relearning: "var(--state-relearning)",
    young: BAR_COLORS.greenSoft,
    mature: BAR_COLORS.green,
    suspended: BAR_COLORS.muted,
    buried: BAR_COLORS.purple,
  };
  const counts = report.card_counts;
  const denominator = separate ? counts.cards : counts.total;
  const buriedByKey = new Map(
    (counts.buried_slices ?? []).map((slice) => [slice.key, slice.count]),
  );
  const slices = counts.slices.map((slice) => {
    const count = separate
      ? slice.count - (buriedByKey.get(slice.key) ?? 0)
      : slice.count;
    return {
      key: slice.key,
      label: slice.label,
      count,
      color: colors[slice.key] ?? BAR_COLORS.blue,
      percentage: percentValue(
        denominator ? (count / denominator) * 100 : 0,
      ),
    };
  });
  if (separate) {
    if (counts.suspended > 0) {
      slices.push({
        key: "suspended",
        label: "Suspended",
        count: counts.suspended,
        color: colors.suspended ?? BAR_COLORS.muted,
        percentage: percentValue(
          counts.cards ? (counts.suspended / counts.cards) * 100 : 0,
        ),
      });
    }
    if (counts.buried > 0) {
      slices.push({
        key: "buried",
        label: "Buried",
        count: counts.buried,
        color: colors.buried ?? BAR_COLORS.purple,
        percentage: percentValue(
          counts.cards ? (counts.buried / counts.cards) * 100 : 0,
        ),
      });
    }
  }
  return (
    <GraphCard
      id="card-counts"
      title="Card Counts"
      description="Composition of the current card collection."
      controls={
        <CheckBox
          label="Separate suspended/buried cards"
          checked={separate}
          onChange={setSeparate}
        />
      }
      empty={report.card_counts.cards === 0}
    >
      <div className={styles.pieRow}>
        <PieChart
          slices={slices.map((slice) => ({
            label: slice.label,
            count: slice.count,
            color: slice.color,
          }))}
        />
        <table className={styles.countTable} aria-label="Card counts by state">
          <tbody>
            {slices.map((slice) => (
              <tr key={slice.key}>
                <th scope="row">
                  <span className={styles.countLabel}>
                    <span
                      className={styles.countSwatch}
                      style={{ background: slice.color }}
                      aria-hidden="true"
                    />
                    {slice.label}
                  </span>
                </th>
                <td>{number(slice.count)}</td>
                <td>{slice.percentage}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{number(denominator)}</td>
              <td>{percentValue(100)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </GraphCard>
  );
}

function HistogramCard({
  id,
  title,
  description,
  distribution,
  range,
  onRangeChange,
  footer,
  labelsAsPercent,
}: {
  id: StatisticsGraphId;
  title: string;
  description: string;
  distribution: Report["review_intervals"];
  range: "1m" | "50" | "95" | "all";
  onRangeChange: (next: "1m" | "50" | "95" | "all") => void;
  footer: string | null;
  labelsAsPercent: boolean;
}) {
  const cutoff =
    range === "1m"
      ? 30
      : range === "50"
        ? distribution.p50
        : range === "95"
          ? distribution.p95
          : distribution.maximum;
  const bins = distribution.bins.filter(
    (bin) => range === "all" || bin.low < cutoff || cutoff === 0,
  );
  const shown = bins.length > 0 ? bins : distribution.bins.slice(0, 1);
  return (
    <GraphCard
      id={id}
      title={title}
      description={description}
      controls={
        <RadioGroup
          name={`${title} range`}
          value={range}
          options={[
            { value: "1m", label: "1 month" },
            { value: "50", label: "50%" },
            { value: "95", label: "95%" },
            { value: "all", label: "all" },
          ]}
          onChange={onRangeChange}
        />
      }
      empty={distribution.total === 0}
      footer={distribution.total > 0 ? footer : null}
    >
      <BarChart
        labels={shown.map((bin) =>
          labelsAsPercent
            ? `${Math.round(bin.low)}%`
            : `${Math.round(bin.low)}`,
        )}
        series={[
          {
            label: "Cards",
            color: BAR_COLORS.blue,
            values: shown.map((bin) => bin.count),
          },
        ]}
        height={170}
        labelEvery={Math.max(1, Math.ceil(shown.length / 8))}
      />
    </GraphCard>
  );
}
