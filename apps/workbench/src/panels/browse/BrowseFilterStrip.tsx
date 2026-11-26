import type { TagOut } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useRef, useState } from "react";

import { buildTagTree, type TagTreeNode } from "../../shell/tagTree";
import type { RsdCondition } from "../../shell/rsd";
import { buildDeckTree, type DeckTreeNode } from "./browseDeckTree";
import {
  buildFilterFragment,
  changeRowTerm,
  countFilterRows,
  duplicateIncludeRow,
  duplicateRowWarning,
  FILTER_STATE_LABELS,
  FILTER_STATES,
  FILTER_TERMS,
  filterTermLabel,
  isAddedDateTerm,
  isBooleanTerm,
  isCategoricalTerm,
  isDateTerm,
  isDurationTerm,
  isRangeTerm,
  isRsdTerm,
  newFilterRow,
  orderDeckTreeForCurrent,
  parseDuration,
  rsdFromRows,
  termOptionDisabled,
  validateFilterRows,
  type FilterRow,
  type FilterState,
  type FilterTerm,
} from "./elementFilter";
import styles from "./BrowseFilterStrip.module.css";

const TERM_GROUPS = ["Categorical", "Availability", "Ranges", "Dates"].map(
  (group) => ({
    group,
    terms: FILTER_TERMS.filter((term) => term.group === group),
  }),
);

interface DeckOption {
  path: string;
  segment: string;
  depth: number;
}

function flattenDeckOptions(
  nodes: DeckTreeNode[],
  depth = 0,
): DeckOption[] {
  const options: DeckOption[] = [];
  for (const node of nodes) {
    options.push({ path: node.path, segment: node.segment, depth });
    options.push(...flattenDeckOptions(node.children, depth + 1));
  }
  return options;
}

interface TagOption {
  path: string;
  segment: string;
  depth: number;
  own: number;
  total: number;
}

function flattenTagOptions(
  nodes: TagTreeNode[],
  depth = 0,
): TagOption[] {
  const options: TagOption[] = [];
  for (const node of nodes) {
    options.push({
      path: node.path,
      segment: node.segment,
      depth,
      own: node.own,
      total: node.total,
    });
    options.push(...flattenTagOptions(node.children, depth + 1));
  }
  return options;
}

const DEFAULT_IMPORTANCE_FILTER_LABELS = [
  { tier: "a" as const, label: "Vital", value: 9 },
  { tier: "b" as const, label: "High-Yield", value: 5 },
  { tier: "c" as const, label: "Testable", value: 2 },
];

function importanceOptions(
  labels: Array<{ tier: "a" | "b" | "c"; label: string; value: number }>,
): Array<{ value: string; label: string }> {
  const source = labels.length > 0 ? labels : DEFAULT_IMPORTANCE_FILTER_LABELS;
  return [...source]
    .sort((left, right) => right.value - left.value)
    .map((item) => ({
      value: item.tier,
      label: `${item.tier.toUpperCase()} — ${item.label} (${item.value.toFixed(
        1,
      )})`,
    }));
}

function durationHint(raw: string): string {
  const days = parseDuration(raw);
  if (days === null) {
    return "";
  }
  return `${Number(days.toFixed(2))} days`;
}

function retentionConvert(raw: string, nextUnit: "percent" | "fraction"): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return raw;
  }
  const converted =
    nextUnit === "fraction" ? value / 100 : value * 100;
  return String(Number(converted.toFixed(4)));
}

export interface BrowseFilterStripProps {
  rows: FilterRow[];
  onRowsChange(rows: FilterRow[]): void;
  onApply(rows: FilterRow[], fragment: string): void;
  onClear(): void;
  onOpenSaved(): void;
  previewCount(
    fragment: string,
    rsd: RsdCondition | null,
    signal: AbortSignal,
  ): Promise<number | null>;
  rowLimit: number;
  deckPaths: string[];
  tags: TagOut[];
  currentDeckPath: string | null;
  noteTypes: Array<{ key: string; name: string }>;
  importanceLabels: Array<{
    tier: "a" | "b" | "c";
    label: string;
    value: number;
  }>;
  /** Default target day when an RSD row is added. */
  rsdDefaultDate: string;
}

export function BrowseFilterStrip({
  rows,
  onRowsChange,
  onApply,
  onClear,
  onOpenSaved,
  previewCount,
  rowLimit,
  deckPaths,
  tags,
  currentDeckPath,
  noteTypes,
  importanceLabels,
  rsdDefaultDate,
}: BrowseFilterStripProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [openPicker, setOpenPicker] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const tagSearchRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateFilterRows(rows), [rows]);
  const fragment = useMemo(() => buildFilterFragment(rows), [rows]);
  const rsd = useMemo(() => rsdFromRows(rows), [rows]);
  const duplicate = useMemo(() => duplicateRowWarning(rows), [rows]);
  const activeCount = useMemo(() => countFilterRows(rows), [rows]);
  const importances = useMemo(
    () => importanceOptions(importanceLabels),
    [importanceLabels],
  );
  const sortedNoteTypes = useMemo(
    () => [...noteTypes].sort((left, right) => left.name.localeCompare(right.name)),
    [noteTypes],
  );
  const deckOptions = useMemo(() => {
    const tree = orderDeckTreeForCurrent(buildDeckTree(deckPaths), currentDeckPath);
    return flattenDeckOptions(tree);
  }, [currentDeckPath, deckPaths]);
  const visibleDeckOptions = useMemo(() => {
    const needle = pickerSearch.trim().toLowerCase();
    return needle === ""
      ? deckOptions
      : deckOptions.filter((option) =>
          option.path.toLowerCase().includes(needle),
        );
  }, [deckOptions, pickerSearch]);
  const tagOptions = useMemo(
    () => flattenTagOptions(buildTagTree(tags)),
    [tags],
  );
  const visibleTagOptions = useMemo(() => {
    const needle = pickerSearch.trim().toLowerCase();
    if (needle === "") {
      return tagOptions;
    }
    const rank = (option: TagOption): number => {
      const path = option.path.toLowerCase();
      return path === needle ? 0 : path.startsWith(needle) ? 1 : 2;
    };
    return tagOptions
      .filter((option) => option.path.toLowerCase().includes(needle))
      .sort(
        (left, right) =>
          rank(left) - rank(right) || left.path.localeCompare(right.path),
      );
  }, [pickerSearch, tagOptions]);

  useEffect(() => {
    if (openPicker === null) {
      return;
    }
    const closeOnOutsideClick = (event: PointerEvent): void => {
      const target = event.target;
      const openRow = rowRefs.current.get(openPicker);
      if (target instanceof Node && openRow?.contains(target)) {
        return;
      }
      // An Edit button owns its own toggle; never let a stale listener swallow
      // the click that is meant to open that row's picker.
      if (
        target instanceof Element &&
        target.closest('[data-testid="browse-filter-edit-values"]') !== null
      ) {
        return;
      }
      setOpenPicker(null);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpenPicker(null);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openPicker]);

  useEffect(() => {
    if (!validation.valid) {
      setCounting(false);
      setCount(null);
      return;
    }
    const controller = new AbortController();
    setCounting(true);
    const timer = window.setTimeout(() => {
      previewCount(fragment, rsd, controller.signal)
        .then((next) => {
          if (!controller.signal.aborted) {
            setCount(next);
            setCounting(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setCount(null);
            setCounting(false);
          }
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fragment, previewCount, rsd, validation.valid]);

  function updateRow(id: string, patch: Partial<FilterRow>): void {
    onRowsChange(
      rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function removeRow(id: string): void {
    // Any row can go, including the last one: an empty builder is valid and
    // keeps the + Add row action.
    onRowsChange(rows.filter((row) => row.id !== id));
    if (openPicker === id) {
      setOpenPicker(null);
    }
  }

  function addRow(): void {
    if (rows.length >= rowLimit) {
      return;
    }
    onRowsChange([...rows, newFilterRow(null)]);
  }

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) {
        window.clearTimeout(noticeTimer.current);
      }
    },
    [],
  );

  function showNotice(message: string): void {
    setNotice(message);
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
    }
    noticeTimer.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimer.current = null;
    }, 4000);
  }

  function focusExistingTerm(term: FilterTerm): void {
    const existing = rows.find(
      (item) =>
        item.term === term &&
        (item.mode === "include" || isBooleanTerm(term) || isRsdTerm(term)),
    );
    if (existing === undefined) {
      return;
    }
    const element = rowRefs.current.get(existing.id);
    element?.scrollIntoView({ block: "nearest" });
    element
      ?.querySelector<HTMLSelectElement>('select[aria-label="Filter term"]')
      ?.focus();
  }

  function toggleValue(row: FilterRow, value: string): void {
    const values = row.values.includes(value)
      ? row.values.filter((item) => item !== value)
      : [...row.values, value];
    updateRow(row.id, { values });
  }

  function togglePicker(row: FilterRow): void {
    setPickerSearch("");
    setOpenPicker((current) => (current === row.id ? null : row.id));
  }

  function renderTermSelect(row: FilterRow) {
    return (
      <select
        className={styles.termSelect}
        aria-label="Filter term"
        data-testid="browse-filter-term"
        value={row.term ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          const term = value === "" ? null : (value as FilterTerm);
          if (term !== null && termOptionDisabled(rows, row, term)) {
            showNotice(
              isBooleanTerm(term)
                ? `${filterTermLabel(term)} is already in the filter. Refer to that row.`
                : `${filterTermLabel(term)} is already included. Edit that row instead.`,
            );
            focusExistingTerm(term);
            return;
          }
          onRowsChange(
            rows.map((item) => {
              if (item.id !== row.id) {
                return item;
              }
              const next = changeRowTerm(item, term, currentDeckPath);
              return term === "rsd"
                ? { ...next, rsdDate: rsdDefaultDate }
                : next;
            }),
          );
          if (term === "tag") {
            setPickerSearch("");
            setOpenPicker(row.id);
          } else {
            setOpenPicker(null);
          }
        }}
      >
        <option value="">Choose term…</option>
        {TERM_GROUPS.map((group) => (
          <optgroup key={group.group} label={group.group}>
            {group.terms.map((term) => {
              const disabled = termOptionDisabled(rows, row, term.key);
              return (
                <option
                  key={term.key}
                  value={term.key}
                  disabled={disabled}
                >
                  {term.label}
                  {disabled ? " (already added)" : ""}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
    );
  }

  function renderChips(row: FilterRow) {
    if (row.term === "deck") {
      return (
        <>
          {row.values.length === 0 ? (
            <span className={styles.anyValue}>All decks</span>
          ) : (
            row.values.map((value) => (
              <span key={value} className={styles.chip}>
                <b>{value}</b>
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove ${value}`}
                  onClick={() =>
                    updateRow(row.id, {
                      values: row.values.filter((item) => item !== value),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))
          )}
          <button
            type="button"
            className={styles.editValues}
            data-testid="browse-filter-edit-values"
            aria-expanded={openPicker === row.id}
            onClick={() => togglePicker(row)}
          >
            Edit decks
          </button>
        </>
      );
    }
    if (row.term === "tag") {
      return (
        <>
          {row.values.length === 0 ? (
            <span className={styles.anyValue}>Any tag</span>
          ) : (
            row.values.map((value) => (
              <span key={value} className={styles.chip}>
                <b>{value}</b>
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove ${value}`}
                  onClick={() =>
                    updateRow(row.id, {
                      values: row.values.filter((item) => item !== value),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))
          )}
          <button
            type="button"
            className={styles.editValues}
            data-testid="browse-filter-edit-values"
            aria-expanded={openPicker === row.id}
            onClick={() => togglePicker(row)}
          >
            Edit tags
          </button>
        </>
      );
    }
    if (row.term === "state") {
      return (
        <>
          {row.values.length === 0 ? (
            <span className={styles.anyValue}>Any state</span>
          ) : (
            FILTER_STATES.filter((state) => row.values.includes(state)).map(
              (state) => (
                <span key={state} className={styles.chip}>
                  <span
                    className={`${styles.stateDot} ${styles[state]}`}
                    aria-hidden="true"
                  />
                  <b>{FILTER_STATE_LABELS[state]}</b>
                  <button
                    type="button"
                    className={styles.chipRemove}
                    aria-label={`Remove ${FILTER_STATE_LABELS[state]}`}
                    onClick={() =>
                      updateRow(row.id, {
                        values: row.values.filter((item) => item !== state),
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ),
            )
          )}
          <button
            type="button"
            className={styles.editValues}
            data-testid="browse-filter-edit-values"
            aria-expanded={openPicker === row.id}
            onClick={() => togglePicker(row)}
          >
            Edit states
          </button>
        </>
      );
    }
    if (row.term === "noteType") {
      return (
        <>
          {row.values.length === 0 ? (
            <span className={styles.anyValue}>All note types</span>
          ) : (
            row.values.map((value) => (
              <span key={value} className={styles.chip}>
                <b>{value}</b>
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove ${value}`}
                  onClick={() =>
                    updateRow(row.id, {
                      values: row.values.filter((item) => item !== value),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))
          )}
          <button
            type="button"
            className={styles.editValues}
            data-testid="browse-filter-edit-values"
            aria-expanded={openPicker === row.id}
            onClick={() => togglePicker(row)}
          >
            Edit note types
          </button>
        </>
      );
    }
    return null;
  }

  function renderPicker(row: FilterRow) {
    if (openPicker !== row.id) {
      return null;
    }
    if (row.term === "deck") {
      return (
        <div className={styles.picker} role="group" aria-label="Choose decks">
          <input
            className={styles.pickerSearch}
            type="search"
            data-testid="browse-filter-deck-search"
            placeholder="Search decks…"
            value={pickerSearch}
            onChange={(event) => setPickerSearch(event.target.value)}
          />
          <div className={styles.deckList}>
            {visibleDeckOptions.map((option) => (
              <label
                key={option.path}
                className={styles.deckOption}
                style={{ paddingLeft: 8 + option.depth * 16 }}
              >
                <input
                  type="checkbox"
                  checked={row.values.includes(option.path)}
                  onChange={() => toggleValue(row, option.path)}
                />
                <span>{option.segment}</span>
                {option.path === currentDeckPath ? (
                  <span className={styles.currentMark}>current</span>
                ) : null}
              </label>
            ))}
            {visibleDeckOptions.length === 0 ? (
              <span className={styles.emptyPicker}>No decks match.</span>
            ) : null}
          </div>
          <label className={styles.subdeckToggle}>
            <input
              type="checkbox"
              checked={row.includeSubdecks}
              onChange={(event) =>
                updateRow(row.id, { includeSubdecks: event.target.checked })
              }
            />
            Include subdecks
          </label>
          {row.values.length > 0 ? (
            <button
              type="button"
              className={styles.pickerClear}
              onClick={() => updateRow(row.id, { values: [] })}
            >
              Clear decks
            </button>
          ) : null}
        </div>
      );
    }
    if (row.term === "tag") {
      const tagChoices = row.includeChildren
        ? visibleTagOptions
        : visibleTagOptions.filter((option) => option.own > 0);
      return (
        <div className={styles.picker} role="group" aria-label="Choose tags">
          <input
            ref={tagSearchRef}
            className={styles.pickerSearch}
            type="search"
            placeholder="Search tags…"
            value={pickerSearch}
            autoFocus
            data-testid="browse-filter-tag-search"
            onChange={(event) => setPickerSearch(event.target.value)}
          />
          <div className={styles.deckList}>
            {tagChoices.map((option) => (
              <label
                key={option.path}
                className={styles.deckOption}
                style={{ paddingLeft: 8 + option.depth * 16 }}
                title={option.path}
              >
                <input
                  type="checkbox"
                  aria-label={option.path}
                  checked={row.values.includes(option.path)}
                  onChange={() => {
                    toggleValue(row, option.path);
                    window.requestAnimationFrame(() =>
                      tagSearchRef.current?.focus(),
                    );
                  }}
                />
                <span>{option.segment}</span>
                <span
                  className={styles.tagCount}
                  title={`${option.total} note${option.total === 1 ? "" : "s"} including child tags`}
                >
                  {option.total}
                </span>
              </label>
            ))}
            {tagChoices.length === 0 ? (
              <span className={styles.emptyPicker}>No tags match.</span>
            ) : null}
          </div>
          <label className={styles.subdeckToggle}>
            <input
              type="checkbox"
              checked={row.includeChildren}
              onChange={(event) =>
                updateRow(row.id, { includeChildren: event.target.checked })
              }
            />
            Include child tags
          </label>
          {row.values.length > 0 ? (
            <button
              type="button"
              className={styles.pickerClear}
              onClick={() => updateRow(row.id, { values: [] })}
            >
              Clear tags
            </button>
          ) : null}
        </div>
      );
    }
    if (row.term === "state") {
      return (
        <div className={styles.picker} role="group" aria-label="Choose states">
          {FILTER_STATES.map((state) => (
            <label key={state} className={styles.checkboxOption}>
              <input
                type="checkbox"
                checked={row.values.includes(state)}
                onChange={() => toggleValue(row, state)}
              />
              {FILTER_STATE_LABELS[state]}
            </label>
          ))}
          <p className={styles.pickerHint}>
            Learning includes relearning. All unchecked means any state.
          </p>
        </div>
      );
    }
    if (row.term === "noteType") {
      return (
        <div
          className={styles.picker}
          role="group"
          aria-label="Choose note types"
        >
          <div className={styles.noteTypeList}>
            {sortedNoteTypes.map((noteType) => (
              <label key={noteType.key} className={styles.checkboxOption}>
                <input
                  type="checkbox"
                  checked={row.values.includes(noteType.name)}
                  onChange={() => toggleValue(row, noteType.name)}
                />
                {noteType.name}
              </label>
            ))}
          </div>
          <p className={styles.pickerHint}>
            All unchecked means every note type.
          </p>
        </div>
      );
    }
    return null;
  }

  function renderRsd(row: FilterRow) {
    return (
      <span className={styles.dateValues}>
        <span className={styles.rangeLine}>
          <input
            className={styles.rangeInput}
            type="date"
            value={row.rsdDate}
            aria-label="RSD target date"
            data-testid="browse-filter-rsd-date"
            onChange={(event) =>
              updateRow(row.id, { rsdDate: event.target.value })
            }
          />
          <span>estimates on that day</span>
        </span>
        <span className={styles.rangeLine}>
          <input
            className={styles.rangeInput}
            value={row.min}
            placeholder="Any"
            aria-label="RSD minimum recall"
            data-testid="browse-filter-rsd-min"
            onChange={(event) => updateRow(row.id, { min: event.target.value })}
          />
          <span>to</span>
          <input
            className={styles.rangeInput}
            value={row.max}
            placeholder="Any"
            aria-label="RSD maximum recall"
            data-testid="browse-filter-rsd-max"
            onChange={(event) => updateRow(row.id, { max: event.target.value })}
          />
          <select
            className={styles.unitSelect}
            aria-label="RSD recall unit"
            value={row.unit}
            onChange={(event) => {
              const nextUnit =
                event.target.value === "fraction" ? "fraction" : "percent";
              updateRow(row.id, {
                unit: nextUnit,
                min: retentionConvert(row.min, nextUnit),
                max: retentionConvert(row.max, nextUnit),
              });
            }}
          >
            <option value="percent">%</option>
            <option value="fraction">0.x</option>
          </select>
        </span>
        <span className={styles.unitHint}>
          Uses each card&apos;s stability at that date and assumes no reviews
          before it.
        </span>
        {row.mode === "exclude" ? (
          <span className={styles.unitHint}>
            Cards with no estimate match this exclusion.
          </span>
        ) : null}
      </span>
    );
  }

  function renderRange(row: FilterRow) {
    if (row.term === "importance") {
      const tierMode = row.unit === "tier";
      return (
        <span className={styles.rangeLine}>
          <select
            className={styles.unitSelect}
            aria-label="Importance comparison"
            data-testid="browse-filter-importance-mode"
            value={tierMode ? "tier" : "value"}
            onChange={(event) =>
              updateRow(row.id, {
                unit: event.target.value === "value" ? "value" : "tier",
                min: "",
                max: "",
              })
            }
          >
            <option value="tier">Tier</option>
            <option value="value">Value</option>
          </select>
          {tierMode ? (
            <select
              className={styles.rangeSelect}
              aria-label="Importance tier"
              data-testid="browse-filter-importance-min"
              value={row.min}
              onChange={(event) =>
                updateRow(row.id, {
                  min: event.target.value,
                  max: event.target.value,
                })
              }
            >
              <option value="">Any</option>
              {importances.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <>
              <input
                className={styles.rangeInput}
                inputMode="decimal"
                placeholder="Any"
                aria-label="Minimum importance"
                data-testid="browse-filter-importance-min"
                value={row.min}
                onChange={(event) =>
                  updateRow(row.id, { min: event.target.value })
                }
              />
              <span>to</span>
              <input
                className={styles.rangeInput}
                inputMode="decimal"
                placeholder="Any"
                aria-label="Maximum importance"
                data-testid="browse-filter-importance-max"
                value={row.max}
                onChange={(event) =>
                  updateRow(row.id, { max: event.target.value })
                }
              />
            </>
          )}
        </span>
      );
    }
    if (row.term === "retention") {
      return (
        <span className={styles.rangeLine}>
          <input
            className={styles.rangeInput}
            value={row.min}
            placeholder="Any"
            aria-label="Minimum retention"
            onChange={(event) => updateRow(row.id, { min: event.target.value })}
          />
          <span>to</span>
          <input
            className={styles.rangeInput}
            value={row.max}
            placeholder="Any"
            aria-label="Maximum retention"
            onChange={(event) => updateRow(row.id, { max: event.target.value })}
          />
          <select
            className={styles.unitSelect}
            aria-label="Retention unit"
            value={row.unit}
            onChange={(event) => {
              const nextUnit =
                event.target.value === "fraction" ? "fraction" : "percent";
              updateRow(row.id, {
                unit: nextUnit,
                min: retentionConvert(row.min, nextUnit),
                max: retentionConvert(row.max, nextUnit),
              });
            }}
          >
            <option value="percent">%</option>
            <option value="fraction">0.x</option>
          </select>
        </span>
      );
    }
    const duration = isDurationTerm(row.term);
    const nullable =
      row.term === "stability" ||
      row.term === "difficulty" ||
      row.term === "interval";
    return (
      <>
        <span className={styles.rangeLine}>
          <input
            className={styles.rangeInput}
            value={row.min}
            placeholder="Any"
            aria-label={`${filterTermLabel(row.term)} minimum`}
            onChange={(event) => updateRow(row.id, { min: event.target.value })}
          />
          <span>to</span>
          <input
            className={styles.rangeInput}
            value={row.max}
            placeholder="Any"
            aria-label={`${filterTermLabel(row.term)} maximum`}
            onChange={(event) => updateRow(row.id, { max: event.target.value })}
          />
          <span className={styles.unit}>
            {duration
              ? "d / w / m / y"
              : row.term === "difficulty"
                ? "1–10"
                : ""}
          </span>
          {duration &&
          [durationHint(row.min), durationHint(row.max)].some(Boolean) ? (
            <span className={styles.unitHint}>
              {[durationHint(row.min), durationHint(row.max)]
                .filter(Boolean)
                .join(" – ")}
            </span>
          ) : null}
        </span>
        {nullable && row.mode === "exclude" ? (
          <span className={styles.unitHint}>
            Cards with no value match this exclusion.
          </span>
        ) : null}
      </>
    );
  }

  function renderDate(row: FilterRow) {
    if (row.term === null || !isDateTerm(row.term)) {
      return null;
    }
    const label =
      row.term === "lastReview"
        ? "days ago"
        : "days from today";
    const addedRelative =
      isAddedDateTerm(row.term) && row.dateMode === "relative";
    return (
      <span className={styles.dateValues}>
        <select
          className={styles.dateMode}
          aria-label={`${filterTermLabel(row.term)} input mode`}
          value={row.dateMode}
          onChange={(event) =>
            updateRow(row.id, {
              dateMode:
                event.target.value === "absolute" ? "absolute" : "relative",
            })
          }
        >
          <option value="relative">Relative</option>
          <option value="absolute">Dates</option>
        </select>
        {addedRelative ? (
          <span className={styles.rangeLine}>
            <input
              className={styles.rangeInput}
              value={row.min}
              placeholder="Any"
              aria-label={`${filterTermLabel(row.term)} days`}
              onChange={(event) => updateRow(row.id, { min: event.target.value })}
            />
            <span className={styles.unit}>days</span>
          </span>
        ) : row.dateMode === "relative" ? (
          <span className={styles.rangeLine}>
            <input
              className={styles.rangeInput}
              value={row.min}
              placeholder="Any"
              aria-label={`${filterTermLabel(row.term)} minimum`}
              onChange={(event) => updateRow(row.id, { min: event.target.value })}
            />
            <span>to</span>
            <input
              className={styles.rangeInput}
              value={row.max}
              placeholder="Any"
              aria-label={`${filterTermLabel(row.term)} maximum`}
              onChange={(event) => updateRow(row.id, { max: event.target.value })}
            />
            <span className={styles.unit}>{label}</span>
          </span>
        ) : (
          <span className={styles.rangeLine}>
            <input
              className={styles.rangeInput}
              type="date"
              value={row.dateMin}
              aria-label={`${filterTermLabel(row.term)} start date`}
              onChange={(event) =>
                updateRow(row.id, { dateMin: event.target.value })
              }
            />
            <span>to</span>
            <input
              className={styles.rangeInput}
              type="date"
              value={row.dateMax}
              aria-label={`${filterTermLabel(row.term)} end date`}
              onChange={(event) =>
                updateRow(row.id, { dateMax: event.target.value })
              }
            />
          </span>
        )}
        {addedRelative ? (
          <span className={styles.unitHint}>
            1 = today; 7 = the last 7 days
          </span>
        ) : null}
        {row.term === "nextReview" && row.dateMode === "relative" ? (
          <span className={styles.unitHint}>Negative means overdue</span>
        ) : null}
        {row.term === "lastReview" && row.mode === "exclude" ? (
          <span className={styles.unitHint}>
            Cards with no value match this exclusion.
          </span>
        ) : null}
      </span>
    );
  }

  function renderValues(row: FilterRow) {
    if (row.term === null) {
      return (
        <span className={styles.anyValue}>
          Pick a term, then choose its values.
        </span>
      );
    }
    if (isCategoricalTerm(row.term)) {
      return renderChips(row);
    }
    if (isRsdTerm(row.term)) {
      return renderRsd(row);
    }
    if (isBooleanTerm(row.term)) {
      return (
        <span className={styles.booleanValue}>
          <span className={styles.chip}>
            <b>Yes</b>
          </span>
          <span className={styles.unitHint}>
            Include = {filterTermLabel(row.term).toLowerCase()}; Exclude = not{" "}
            {filterTermLabel(row.term).toLowerCase()}.
          </span>
        </span>
      );
    }
    if (isRangeTerm(row.term)) {
      return renderRange(row);
    }
    return renderDate(row);
  }

  function renderRow(row: FilterRow) {
    const error = validation.errors[row.id];
    return (
      <div
        key={row.id}
        ref={(element) => {
          if (element) {
            rowRefs.current.set(row.id, element);
          } else {
            rowRefs.current.delete(row.id);
          }
        }}
        className={`${styles.row} ${row.mode === "exclude" ? styles.rowExclude : ""}`}
        data-testid="browse-filter-row"
        onKeyDownCapture={(event) => {
          if (openPicker !== row.id || event.key !== "Tab") {
            return;
          }
          window.requestAnimationFrame(() => {
            const active = document.activeElement;
            const rowElement = rowRefs.current.get(row.id);
            if (
              rowElement !== undefined &&
              active instanceof Node &&
              !rowElement.contains(active)
            ) {
              setOpenPicker(null);
            }
          });
        }}
      >
        <button
          type="button"
          className={`${styles.mode} ${
            row.mode === "exclude" ? styles.modeExclude : styles.modeInclude
          }`}
          data-testid="browse-filter-mode"
          aria-label={
            row.mode === "include"
              ? "Row mode: Include. Click to exclude."
              : "Row mode: Exclude. Click to include."
          }
          onClick={() => {
            const next = row.mode === "include" ? "exclude" : "include";
            if (next === "include") {
              const duplicate = duplicateIncludeRow(rows, row);
              if (duplicate !== null && row.term !== null) {
                showNotice(
                  `${filterTermLabel(row.term)} is already included. Edit that row instead.`,
                );
                focusExistingTerm(row.term);
                return;
              }
            }
            updateRow(row.id, { mode: next });
          }}
        >
          {row.mode === "include" ? "Include" : "Exclude"}
        </button>
        {renderTermSelect(row)}
        <div className={styles.values}>{renderValues(row)}</div>
        <button
          type="button"
          className={styles.remove}
          data-testid="browse-filter-remove"
          aria-label="Remove filter row"
          onClick={() => removeRow(row.id)}
        >
          ×
        </button>
        {renderPicker(row)}
        {error ? (
          <p className={styles.rowError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const countText = !validation.valid
    ? "Fix the highlighted rows"
    : counting
      ? "Counting…"
      : count === null
        ? "Count unavailable"
        : `${count.toLocaleString()} card${count === 1 ? "" : "s"} match`;

  return (
    <section
      className={styles.strip}
      id="browse-filter-strip"
      aria-label="Filter rows"
    >
      <div className={styles.bar}>
        <button
          type="button"
          className={styles.chevron}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand filter rows" : "Collapse filter rows"}
          data-testid="browse-filter-collapse"
          onClick={() => setCollapsed((current) => !current)}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        <span className={styles.title}>Filter</span>
        <span className={styles.summary} data-testid="browse-filter-count">
          {rows.length} row{rows.length === 1 ? "" : "s"} · {countText}
        </span>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.button}
          data-testid="browse-filter-saved"
          onClick={onOpenSaved}
        >
          Saved filters…
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="browse-filter-clear"
          onClick={onClear}
        >
          Clear
        </button>
        <button
          type="button"
          className={styles.primary}
          data-testid="browse-filter-apply"
          disabled={!validation.valid}
          onClick={() => onApply(rows, fragment)}
        >
          Apply
        </button>
      </div>
      {collapsed ? null : (
        <div className={styles.body}>
          <div className={styles.rows}>{rows.map((row) => renderRow(row))}</div>
          {rows.length === 0 ? (
            <p className={styles.emptyRows} data-testid="browse-filter-empty">
              No filter rows. Add a row to narrow the cards, or Apply to remove
              the row filter.
            </p>
          ) : null}
          <button
            type="button"
            className={styles.addRow}
            data-testid="browse-filter-add-row"
            disabled={rows.length >= rowLimit}
            title={
              rows.length >= rowLimit
                ? `The filter row limit is ${rowLimit}. Raise it in Settings → Browser search.`
                : "Add a filter row"
            }
            onClick={addRow}
          >
            ＋ Add row
          </button>
          {duplicate !== null ? (
            <p className={styles.warning} role="status">
              {duplicate.message}
            </p>
          ) : null}
          {notice !== null ? (
            <p className={styles.warning} role="status">
              {notice}
            </p>
          ) : null}
          <div className={styles.footer}>
            <span className={styles.footerCount}>{countText}</span>
            <code className={styles.query} data-testid="browse-filter-query">
              {fragment === "" ? "(no filter)" : fragment}
            </code>
            <span className={styles.footerHint}>Rows combine with AND</span>
          </div>
          {activeCount === 0 && rows.length > 0 ? (
            <p className={styles.footerHint}>
              No row limits anything yet. Choose a value or remove the blank
              rows.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
