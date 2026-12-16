import type {
  ImportanceLabelOut,
  PresetOut,
  SettingsOut,
} from "@fsrs-cards/api-client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { useServices } from "../../shell/PanelServicesContext";
import {
  takePendingSettingsTarget,
  type SettingsTarget,
} from "../../shell/settingsIntent";
import {
  DEFAULT_DRAG_CONFIRM,
  loadDragConfirmSettings,
  normalizeDragConfirmSettings,
  saveDragConfirmSettings,
  type DragConfirmSettings,
} from "../../shell/dragConfirm";
import {
  loadStatisticsVisibility,
  saveStatisticsVisibility,
  STATISTICS_GRAPH_IDS,
  STATISTICS_GRAPH_LABELS,
  STATISTICS_TABS,
  type StatisticsGraphId,
} from "../../shell/statisticsPreferences";
import type { PanelProps } from "../../shell/types";
import { AutomationTokensSection } from "./AutomationTokensSection";
import { BackupsSection } from "./BackupsSection";
import { CardTypographySettingsSection } from "./CardTypographySettingsSection";
import { GradeFeedbackSettingsSection } from "./GradeFeedbackSettingsSection";
import { GradingButtonSettingsSection } from "./GradingButtonSettingsSection";
import { TransferSettingsSection } from "./TransferSettingsSection";
import { BrowserEditorSettingsSection } from "./BrowserEditorSettingsSection";
import { BrowserSearchSettingsSection } from "./BrowserSearchSettingsSection";
import { CaptureSettingsSection } from "./CaptureSettingsSection";
import { KeyboardShortcutsSection } from "./KeyboardShortcutsSection";
import { QuickSearchSettingsSection } from "./QuickSearchSettingsSection";
import { ProfileSettingsSection } from "./ProfileSettingsSection";
import { PronunciationSettingsSection } from "./PronunciationSettingsSection";
import { ReviewNextCardSettingsSection } from "./ReviewNextCardSettingsSection";
import { ReviewTheaterSettingsSection } from "./ReviewTheaterSettingsSection";
import { SchedulingToolsSettingsSection } from "./SchedulingToolsSettingsSection";
import { SuggestionSettingsSection } from "./SuggestionSettingsSection";
import { TagSuggestionSettingsSection } from "./TagSuggestionSettingsSection";
import { MediaTagSuggestionSettingsSection } from "./MediaTagSuggestionSettingsSection";
import { MediaThumbnailSettingsSection } from "./MediaThumbnailSettingsSection";
import { ThemeSettingsSection } from "./ThemeSettingsSection";
import { DEFAULT_TIME_ZONE, timeZoneGroups } from "./timeZones";
import styles from "./SettingsPanel.module.css";

interface PresetDraft {
  name: string;
  desired_retention: number;
  new_per_day: number;
  reviews_per_day: number;
}

function draftFrom(preset: PresetOut): PresetDraft {
  return {
    name: preset.name,
    desired_retention: preset.desired_retention,
    new_per_day: preset.new_per_day,
    reviews_per_day: preset.reviews_per_day,
  };
}

const RATING_KEY_FIELDS = [
  { rating: 1, label: "Again" },
  { rating: 2, label: "Hard" },
  { rating: 3, label: "Good" },
  { rating: 4, label: "Easy" },
] as const;

const DEFAULT_RATING_KEYS: Record<1 | 2 | 3 | 4, string> = {
  1: "1",
  2: "2",
  3: "3",
  4: "4",
};

type ImportanceTier = "a" | "b" | "c";

const IMPORTANCE_TIERS: readonly ImportanceTier[] = ["a", "b", "c"];

interface ImportanceLabelDraft {
  tier: ImportanceTier;
  label: string;
  value: string;
}

const DEFAULT_IMPORTANCE_LABELS: ImportanceLabelDraft[] = [
  { tier: "a", label: "Vital", value: "9.0" },
  { tier: "b", label: "High-Yield", value: "5.0" },
  { tier: "c", label: "Testable", value: "2.0" },
];

/** Keep the three fixed tiers in a/b/c order, falling back to the defaults. */
function importanceDrafts(
  labels: readonly ImportanceLabelOut[],
): ImportanceLabelDraft[] {
  return IMPORTANCE_TIERS.map((tier) => {
    const saved = labels.find((entry) => entry.tier === tier);
    const fallback =
      DEFAULT_IMPORTANCE_LABELS.find((entry) => entry.tier === tier) ??
      DEFAULT_IMPORTANCE_LABELS[0]!;
    return {
      tier,
      label: saved?.label ?? fallback.label,
      value: (saved?.value ?? Number(fallback.value)).toFixed(1),
    };
  });
}

const SETTINGS_CATEGORIES = [
  {
    id: "appearance",
    title: "Appearance",
    summary: "Color theme, card text size, and visual presentation.",
    help: "settings",
    helpHint: "Theme, card text size, and visual presentation settings.",
  },
  {
    id: "study",
    title: "Study",
    summary:
      "Calendar, presets, daily limits, review and capture shortcuts, the Next card pause, and importance labels.",
    help: "settings",
    helpHint: "Study calendar, presets, daily limits, review shortcuts, and importance labels.",
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    summary:
      "Active review keys and the card, note, deck, media, and assistant actions waiting for a binding.",
    help: "keyboard-shortcuts",
    helpHint: "Active review keys and the actions awaiting a binding.",
  },
  {
    id: "scheduling",
    title: "Scheduling tools",
    summary:
      "Allowed scopes and FSRS Helper-style scheduling actions.",
    help: "settings",
    helpHint: "Allowed scopes and FSRS Helper-style scheduling actions.",
  },
  {
    id: "review",
    title: "Review & search",
    summary:
      "Statistics, the Browser editor, drag behavior, and the search tools.",
    help: "browse",
    helpHint: "Statistics visibility, Browser editor, drag behavior, and search settings.",
  },
  {
    id: "assistant",
    title: "Assistant & automation",
    summary:
      "Tag suggestions for Fast Add, the note editor, and the Media Library, plus external assistant access.",
    help: "assistant",
    helpHint: "Tag suggestions, assistant access, and automation tokens.",
  },
  {
    id: "data",
    title: "Data & backups",
    summary: "Backup folder, retention, history, and restore.",
    help: "backups",
    helpHint: "Backup folder, retention, history, and restore.",
  },
  {
    id: "profile",
    title: "Profile",
    summary: "Name, password, and this desktop profile.",
    help: "profiles",
    helpHint: "Profile name, password, and this desktop profile.",
  },
] as const;

type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]["id"];

function SettingsCategory({
  category,
  children,
}: {
  category: (typeof SETTINGS_CATEGORIES)[number];
  children: ReactNode;
}) {
  return (
    <section
      className={styles.category}
      data-settings-category={category.id}
      aria-label={category.title}
    >
      <header className={styles.categoryHeader}>
        <h2>
          {category.title}{" "}
          <HelpButton
            topic={category.help}
            hint={category.helpHint}
            subject={`${category.title} settings`}
          />
        </h2>
        <p>{category.summary}</p>
      </header>
      {children}
    </section>
  );
}

export function SettingsPanel({ instance }: PanelProps) {
  const { client, events, platform, profilesManaged } = useServices();
  const categories = profilesManaged
    ? SETTINGS_CATEGORIES
    : SETTINGS_CATEGORIES.filter((category) => category.id !== "profile");
  const [settings, setSettings] = useState<SettingsOut | null>(null);
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [labels, setLabels] = useState<ImportanceLabelDraft[]>(
    DEFAULT_IMPORTANCE_LABELS,
  );
  const [drafts, setDrafts] = useState<Record<string, PresetDraft>>({});
  const [timezone, setTimezone] = useState(DEFAULT_TIME_ZONE);
  const [dayStart, setDayStart] = useState(4);
  const [defaultPreset, setDefaultPreset] = useState("");
  const [retentionChoices, setRetentionChoices] = useState<Array<number | null>>([
    80, 85, 90, 95, 97,
  ]);
  const [ratingKeys, setRatingKeys] = useState<Record<1 | 2 | 3 | 4, string>>(
    DEFAULT_RATING_KEYS,
  );
  const [newPreset, setNewPreset] = useState<PresetDraft>({
    name: "New preset",
    desired_retention: 0.9,
    new_per_day: 20,
    reviews_per_day: 200,
  });
  const [visibleGraphs, setVisibleGraphs] = useState<Set<StatisticsGraphId>>(
    () => loadStatisticsVisibility(),
  );
  const [dragConfirm, setDragConfirm] = useState<DragConfirmSettings>(() =>
    loadDragConfirmSettings(),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategoryId>("appearance");
  const contentRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [settingsResult, presetResult, labelResult] = await Promise.all([
        client.getSettings(),
        client.listPresets(),
        client.listImportanceLabels(),
      ]);
      setSettings(settingsResult);
      setTimezone(settingsResult.timezone);
      setDayStart(settingsResult.day_start_hour);
      setDefaultPreset(settingsResult.default_preset_id ?? "");
      const choices = settingsResult.retention_options.map((value) =>
        Math.round(value * 100),
      );
      setRetentionChoices([
        ...choices,
        ...Array<number | null>(Math.max(0, 5 - choices.length)).fill(null),
      ].slice(0, 5));
      setPresets(presetResult);
      setDrafts(Object.fromEntries(presetResult.map((preset) => [preset.preset_id, draftFrom(preset)])));
      setLabels(importanceDrafts(labelResult));
      setRatingKeys({
        1: settingsResult.rating_keys["1"] ?? DEFAULT_RATING_KEYS[1],
        2: settingsResult.rating_keys["2"] ?? DEFAULT_RATING_KEYS[2],
        3: settingsResult.rating_keys["3"] ?? DEFAULT_RATING_KEYS[3],
        4: settingsResult.rating_keys["4"] ?? DEFAULT_RATING_KEYS[4],
      });
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load settings.");
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const applyTarget = (target: SettingsTarget) => {
      const root = contentRef.current;
      if (!root) {
        return;
      }
      const category = root.querySelector<HTMLElement>(
        `[data-settings-category="${target.category}"]`,
      );
      if (category) {
        category.scrollIntoView({ behavior: "smooth", block: "start" });
        setActiveCategory(target.category as SettingsCategoryId);
      }
      if (target.section) {
        root
          .querySelector<HTMLElement>(
            `[data-settings-section="${target.section}"]`,
          )
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    const pending = takePendingSettingsTarget();
    if (pending) {
      applyTarget(pending);
    }
    return events.on("settings.categoryRequested", applyTarget);
  }, [events]);

  useEffect(() => {
    const root = contentRef.current;
    if (!root || typeof IntersectionObserver === "undefined") {
      return;
    }
    const sections = categories.map((category) =>
      root.querySelector<HTMLElement>(
        `[data-settings-category="${category.id}"]`,
      ),
    ).filter((section): section is HTMLElement => section !== null);
    if (sections.length === 0) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (left, right) =>
              left.boundingClientRect.top - right.boundingClientRect.top,
          )[0];
        if (!top) {
          return;
        }
        const id = (top.target as HTMLElement).dataset.settingsCategory;
        const match = categories.find((category) => category.id === id);
        if (match) {
          setActiveCategory(match.id);
        }
      },
      { root, rootMargin: "0px 0px -65% 0px" },
    );
    for (const section of sections) {
      observer.observe(section);
    }
    return () => observer.disconnect();
  }, []);

  function jumpToCategory(categoryId: SettingsCategoryId) {
    const section = contentRef.current?.querySelector<HTMLElement>(
      `[data-settings-category="${categoryId}"]`,
    );
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveCategory(categoryId);
  }

  async function saveSettings() {
    if (!settings) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const updated = await client.updateSettings({
        version: settings.version,
        timezone,
        day_start_hour: dayStart,
        default_preset_id: defaultPreset || null,
        retention_options: retentionChoices
          .filter((value): value is number => value !== null)
          .map((value) => value / 100),
      });
      setSettings(updated);
      setMessage("Study settings saved.");
      setError(null);
      events.emit("settings.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function saveRatingKeys() {
    if (!settings) {
      return;
    }
    const values = RATING_KEY_FIELDS.map((field) => ratingKeys[field.rating] ?? "");
    if (values.some((value) => [...value].length !== 1 || value.trim() === "")) {
      setError("Each rating needs one non-space character.");
      return;
    }
    if (new Set(values.map((value) => value.toLowerCase())).size !== values.length) {
      setError("Each rating needs a different key.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const updated = await client.updateSettings({
        version: settings.version,
        rating_keys: Object.fromEntries(
          RATING_KEY_FIELDS.map((field) => [
            String(field.rating),
            ratingKeys[field.rating],
          ]),
        ),
      });
      setSettings(updated);
      setRatingKeys({
        1: updated.rating_keys["1"] ?? DEFAULT_RATING_KEYS[1],
        2: updated.rating_keys["2"] ?? DEFAULT_RATING_KEYS[2],
        3: updated.rating_keys["3"] ?? DEFAULT_RATING_KEYS[3],
        4: updated.rating_keys["4"] ?? DEFAULT_RATING_KEYS[4],
      });
      setMessage("Review shortcut keys saved.");
      setError(null);
      events.emit("settings.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the shortcut keys.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function savePreset(preset: PresetOut) {
    const draft = drafts[preset.preset_id];
    if (!draft) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const updated = await client.updatePreset(preset.preset_id, {
        version: preset.version,
        name: draft.name,
        desired_retention: draft.desired_retention,
        new_per_day: draft.new_per_day,
        reviews_per_day: draft.reviews_per_day,
      });
      setPresets((current) =>
        current.map((item) => (item.preset_id === preset.preset_id ? updated : item)),
      );
      setDrafts((current) => ({ ...current, [updated.preset_id]: draftFrom(updated) }));
      setMessage(`Preset ${updated.name} saved.`);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the preset.");
    } finally {
      setBusy(false);
    }
  }

  async function createPreset() {
    setBusy(true);
    try {
      const created = await client.createPreset({
        name: newPreset.name,
        desired_retention: newPreset.desired_retention,
        enable_fuzzing: true,
        maximum_interval: 36500,
        new_per_day: newPreset.new_per_day,
        reviews_per_day: newPreset.reviews_per_day,
      });
      setPresets((current) => [...current, created]);
      setDrafts((current) => ({ ...current, [created.preset_id]: draftFrom(created) }));
      setMessage(`Preset ${created.name} created.`);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the preset.");
    } finally {
      setBusy(false);
    }
  }

  async function deletePreset(preset: PresetOut) {
    setBusy(true);
    try {
      await client.deletePreset(preset.preset_id);
      await load();
      setMessage(`Preset ${preset.name} deleted.`);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the preset.");
    } finally {
      setBusy(false);
    }
  }

  function toggleGraph(id: StatisticsGraphId, checked: boolean) {
    setVisibleGraphs((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      saveStatisticsVisibility(next);
      events.emit("statistics.visibilityChanged", {});
      return next;
    });
  }

  function updateDragConfirm(next: DragConfirmSettings) {
    const normalized = normalizeDragConfirmSettings(next);
    setDragConfirm(normalized);
    saveDragConfirmSettings(normalized);
  }

  function showAllGraphs() {
    const next = new Set<StatisticsGraphId>(STATISTICS_GRAPH_IDS);
    setVisibleGraphs(next);
    saveStatisticsVisibility(next);
    events.emit("statistics.visibilityChanged", {});
  }

  async function saveLabels() {
    const parsed = labels.map((entry) => ({
      ...entry,
      numeric: Number(entry.value),
    }));
    const invalid = parsed.find(
      (entry) =>
        !entry.label.trim() ||
        !Number.isFinite(entry.numeric) ||
        entry.numeric < 1 ||
        entry.numeric > 9.9 ||
        Math.abs(entry.numeric * 10 - Math.round(entry.numeric * 10)) > 1e-6,
    );
    if (invalid) {
      setError(
        "Each importance value must be between 1.0 and 9.9 with one decimal.",
      );
      return;
    }
    const valueFor = (tier: ImportanceTier) =>
      parsed.find((entry) => entry.tier === tier)?.numeric ?? 0;
    if (!(valueFor("a") > valueFor("b") && valueFor("b") > valueFor("c"))) {
      setError("Importance values must stay ordered a > b > c.");
      return;
    }
    setBusy(true);
    try {
      const saved = await client.saveImportanceLabels({
        labels: parsed.map((entry) => ({
          tier: entry.tier,
          label: entry.label.trim(),
          value: entry.numeric,
        })),
      });
      setLabels(importanceDrafts(saved));
      setMessage("Importance labels saved.");
      setError(null);
      events.emit("settings.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save labels.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={styles.panel}
      data-testid="settings-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <div>
          <h1>Settings</h1>
          <p>
            Theme, study calendar, presets, review tools, search, automation,
            and data backups.
          </p>
        </div>
        <div className={styles.headerActions}>
          <button className={styles.ghost} type="button" onClick={() => void load()}>
            Refresh
          </button>
          <HelpButton
            topic="settings"
            subject="Settings"
            hint="Theme, study calendar, presets, review tools, keyboard shortcuts, search, automation, and data backups."
          />
        </div>
      </header>

      <div className={styles.body}>
        <div className={styles.layout}>
          <nav className={styles.nav} aria-label="Settings sections">
            <ul className={styles.navList}>
              {categories.map((category) => {
                const active = category.id === activeCategory;
                return (
                  <li key={category.id}>
                    <button
                      type="button"
                      className={
                        active
                          ? `${styles.navButton} ${styles.navButtonActive}`
                          : styles.navButton
                      }
                      aria-current={active ? "true" : undefined}
                      onClick={() => jumpToCategory(category.id)}
                    >
                      {category.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className={styles.content} ref={contentRef}>
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
            {message ? <p className={styles.message}>{message}</p> : null}

            <SettingsCategory category={SETTINGS_CATEGORIES[0]}>
              <ThemeSettingsSection />
              <CardTypographySettingsSection />
              <GradingButtonSettingsSection />
              <ReviewTheaterSettingsSection />
              <MediaThumbnailSettingsSection />
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[1]}>
              <ReviewNextCardSettingsSection />
              <GradeFeedbackSettingsSection />

              <PronunciationSettingsSection />

              <CaptureSettingsSection />

              <section className={styles.block}>
                <h2>Study calendar</h2>
                <div className={styles.row}>
                  <label>
                    Time zone
                    <select
                      value={timezone}
                      onChange={(event) => setTimezone(event.target.value)}
                    >
                      {timeZoneGroups(timezone).map((group) => (
                        <optgroup key={group.label} label={group.label}>
                          {group.options.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label>
                    Day starts at hour
                    <NumberInput
                      min={0}
                      max={23}
                      value={dayStart}
                      fallback={4}
                      onChange={(value) => setDayStart(value)}
                    />
                  </label>
                  <label>
                    Default preset
                    <select
                      value={defaultPreset}
                      onChange={(event) => setDefaultPreset(event.target.value)}
                    >
                      <option value="">None</option>
                      {presets.map((preset) => (
                        <option key={preset.preset_id} value={preset.preset_id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className={styles.hint}>
                  The time zone and day-start hour define which study day a review
                  belongs to. The choice is saved in this profile; a new profile
                  starts with your device's time zone.
                </p>
                <p className={styles.hint}>
                  Card retention choices shown in the review card options. Use up to five whole
                  percentages between 80 and 97; leave a field blank to show fewer choices.
                </p>
                <div className={styles.row}>
                  {retentionChoices.map((value, index) => (
                    <label key={index}>
                      Choice {index + 1} (%)
                      <input
                        type="number"
                        min={80}
                        max={97}
                        step={1}
                        placeholder="—"
                        value={value ?? ""}
                        onChange={(event) => {
                          const raw = event.target.value;
                          setRetentionChoices((current) =>
                            current.map((entry, position) =>
                              position === index
                                ? raw === ""
                                  ? null
                                  : Number(raw)
                                : entry,
                            ),
                          );
                        }}
                      />
                    </label>
                  ))}
                </div>
                <button className={styles.primary} type="button" onClick={saveSettings} disabled={busy}>
                  Save study settings
                </button>
              </section>

              <section className={styles.block}>
                <h2>Presets</h2>
                <div className={styles.presetList}>
                  {presets.map((preset) => {
                    const draft = drafts[preset.preset_id] ?? draftFrom(preset);
                    return (
                      <div className={styles.preset} key={preset.preset_id}>
                        <div className={styles.row}>
                          <label>
                            Name
                            <input
                              value={draft.name}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [preset.preset_id]: { ...draft, name: event.target.value },
                                }))
                              }
                            />
                          </label>
                          <label>
                            Retention
                            <NumberInput
                              step="0.01"
                              min={0.01}
                              max={0.99}
                              value={draft.desired_retention}
                              fallback={preset.desired_retention}
                              onChange={(value) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [preset.preset_id]: {
                                    ...draft,
                                    desired_retention: value,
                                  },
                                }))
                              }
                            />
                          </label>
                          <label>
                            New/day
                            <NumberInput
                              min={0}
                              value={draft.new_per_day}
                              fallback={preset.new_per_day}
                              onChange={(value) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [preset.preset_id]: {
                                    ...draft,
                                    new_per_day: value,
                                  },
                                }))
                              }
                            />
                          </label>
                          <label>
                            Reviews/day
                            <NumberInput
                              min={0}
                              value={draft.reviews_per_day}
                              fallback={preset.reviews_per_day}
                              onChange={(value) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [preset.preset_id]: {
                                    ...draft,
                                    reviews_per_day: value,
                                  },
                                }))
                              }
                            />
                          </label>
                          <span className={styles.hint}>v{preset.version}</span>
                        </div>
                        <div className={styles.actions}>
                          <button
                            className={styles.primary}
                            type="button"
                            onClick={() => void savePreset(preset)}
                            disabled={busy}
                          >
                            Save preset
                          </button>
                          <button
                            className={styles.danger}
                            type="button"
                            onClick={() => void deletePreset(preset)}
                            disabled={busy}
                          >
                            Delete preset
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className={styles.row}>
                  <label>
                    New preset name
                    <input
                      value={newPreset.name}
                      onChange={(event) =>
                        setNewPreset({ ...newPreset, name: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Retention
                    <NumberInput
                      step="0.01"
                      value={newPreset.desired_retention}
                      fallback={0.9}
                      onChange={(value) =>
                        setNewPreset({
                          ...newPreset,
                          desired_retention: value,
                        })
                      }
                    />
                  </label>
                  <label>
                    New/day
                    <NumberInput
                      value={newPreset.new_per_day}
                      fallback={20}
                      onChange={(value) =>
                        setNewPreset({ ...newPreset, new_per_day: value })
                      }
                    />
                  </label>
                  <label>
                    Reviews/day
                    <NumberInput
                      value={newPreset.reviews_per_day}
                      fallback={200}
                      onChange={(value) =>
                        setNewPreset({
                          ...newPreset,
                          reviews_per_day: value,
                        })
                      }
                    />
                  </label>
                </div>
                <button className={styles.ghost} type="button" onClick={() => void createPreset()} disabled={busy}>
                  Create preset
                </button>
              </section>

              <section className={styles.block}>
                <h2>Review shortcuts</h2>
                <div className={styles.row}>
                  {RATING_KEY_FIELDS.map((field) => (
                    <label key={field.rating}>
                      {field.label}
                      <input
                        maxLength={1}
                        value={ratingKeys[field.rating]}
                        onChange={(event) =>
                          setRatingKeys((current) => ({
                            ...current,
                            [field.rating]: event.target.value.slice(-1),
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <p className={styles.hint}>
                  Single keys that rate the card during review. Defaults follow Anki
                  (1 = Again, 2 = Hard, 3 = Good, 4 = Easy). Enter and Space always choose Good.
                  The keys are kept with your profile.
                </p>
                <button
                  className={styles.primary}
                  type="button"
                  onClick={() => void saveRatingKeys()}
                  disabled={busy}
                >
                  Save review shortcuts
                </button>
              </section>

              <section className={styles.block}>
                <h2>Importance labels</h2>
                <p className={styles.blockHint}>
                  Three fixed tiers order cards and sessions; they never change
                  FSRS scheduling. Values must stay ordered a &gt; b &gt; c.
                </p>
                <div className={styles.labels}>
                  {labels.map((label, index) => (
                    <div key={label.tier} className={styles.importanceLabel}>
                      <label>
                        {label.tier.toUpperCase()} label
                        <input
                          value={label.label}
                          maxLength={40}
                          onChange={(event) =>
                            setLabels((current) =>
                              current.map((item, position) =>
                                position === index
                                  ? { ...item, label: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        Value
                        <input
                          type="number"
                          min={1}
                          max={9.9}
                          step={0.1}
                          value={label.value}
                          onChange={(event) =>
                            setLabels((current) =>
                              current.map((item, position) =>
                                position === index
                                  ? { ...item, value: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>
                  ))}
                </div>
                <button className={styles.primary} type="button" onClick={() => void saveLabels()} disabled={busy}>
                  Save importance labels
                </button>
              </section>
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[2]}>
              <KeyboardShortcutsSection ratingKeys={ratingKeys} />
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[3]}>
              <SchedulingToolsSettingsSection />
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[4]}>
              <section className={styles.block} data-testid="statistics-settings">
                <h2>
                  Statistics{" "}
                  <HelpButton
                    topic="graphics-statistics"
                    subject="Statistics settings"
                    hint="Choose which graphs appear in each Graphics Statistics tab."
                  />
                </h2>
                <p className={styles.blockHint}>
                  Choose which graphs appear in each Graphics Statistics tab. Hidden
                  graphs keep their controls out of the window; no data is deleted.
                </p>
                <div className={styles.statisticsToolbar}>
                  <span className={styles.statisticsSummary}>
                    {visibleGraphs.size} of {STATISTICS_GRAPH_IDS.length} graphs visible
                  </span>
                  <button
                    className={styles.ghost}
                    type="button"
                    onClick={showAllGraphs}
                    disabled={visibleGraphs.size === STATISTICS_GRAPH_IDS.length}
                  >
                    Show all graphs
                  </button>
                </div>
                <div className={styles.statisticsGroups}>
                  {STATISTICS_TABS.map((tab) => {
                    const shown = tab.graphIds.filter((id) =>
                      visibleGraphs.has(id),
                    ).length;
                    return (
                      <section
                        key={tab.id}
                        className={styles.statisticsGroup}
                        aria-label={`${tab.title} graphs`}
                      >
                        <header className={styles.statisticsGroupHeader}>
                          <h3 className={styles.statisticsGroupTitle}>
                            {tab.title}
                          </h3>
                          <span className={styles.statisticsGroupCount}>
                            {shown}/{tab.graphIds.length}
                          </span>
                        </header>
                        <p className={styles.statisticsGroupDescription}>
                          {tab.description}
                        </p>
                        <div className={styles.checkboxList}>
                          {tab.graphIds.map((id) => (
                            <label key={id} className={styles.checkbox}>
                              <input
                                type="checkbox"
                                checked={visibleGraphs.has(id)}
                                onChange={(event) =>
                                  toggleGraph(id, event.target.checked)
                                }
                              />
                              <span>{STATISTICS_GRAPH_LABELS[id]}</span>
                            </label>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </section>

              {settings ? (
                <BrowserEditorSettingsSection settings={settings} onSaved={setSettings} />
              ) : null}

              <section className={styles.block}>
                <h2>Drag and drop</h2>
                <p className={styles.blockHint}>
                  Choose which drops in the Browse panel ask before applying. Undo and
                  redo always cover the last drag updates. Stored in this browser
                  profile.
                </p>
                <div className={styles.checkboxGrid}>
                  <label className={styles.checkbox}>
                    <input
                      type="checkbox"
                      checked={dragConfirm.deck}
                      onChange={(event) =>
                        updateDragConfirm({
                          ...dragConfirm,
                          deck: event.target.checked,
                        })
                      }
                    />
                    <span>Ask before moving cards to another deck</span>
                  </label>
                  <label className={styles.checkbox}>
                    <input
                      type="checkbox"
                      checked={dragConfirm.tags}
                      onChange={(event) =>
                        updateDragConfirm({
                          ...dragConfirm,
                          tags: event.target.checked,
                        })
                      }
                    />
                    <span>Ask before adding a tag</span>
                  </label>
                  <label className={styles.checkbox}>
                    <input
                      type="checkbox"
                      checked={dragConfirm.flags}
                      onChange={(event) =>
                        updateDragConfirm({
                          ...dragConfirm,
                          flags: event.target.checked,
                        })
                      }
                    />
                    <span>Ask before changing flags</span>
                  </label>
                </div>
                <label className={styles.threshold}>
                  Only when a drop affects at least
                  <NumberInput
                    min={1}
                    max={2000}
                    step={1}
                    value={dragConfirm.minCards}
                    fallback={DEFAULT_DRAG_CONFIRM.minCards}
                    onChange={(value) =>
                      updateDragConfirm({
                        ...dragConfirm,
                        minCards: value,
                      })
                    }
                  />
                  cards
                </label>
              </section>

              <BrowserSearchSettingsSection />

              <QuickSearchSettingsSection />
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[5]}>
              {settings ? (
                <SuggestionSettingsSection settings={settings} onSaved={setSettings} />
              ) : null}

              <TagSuggestionSettingsSection />

              <MediaTagSuggestionSettingsSection />

              <AutomationTokensSection />
            </SettingsCategory>

            <SettingsCategory category={SETTINGS_CATEGORIES[6]}>
              <BackupsSection />
              <TransferSettingsSection />
            </SettingsCategory>

            {profilesManaged ? (
              <SettingsCategory category={SETTINGS_CATEGORIES[7]}>
                <ProfileSettingsSection client={client} platform={platform} />
              </SettingsCategory>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
