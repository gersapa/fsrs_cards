import type {
  DeckDailyLimitsOut,
  DeckOut,
  PresetOptimizationStatusOut,
  PresetOptionsOut,
  PresetOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import {
  deckDraftFrom,
  deckInheritedLimit,
  limitText,
  parseOptionalLimit,
  todayDraftFrom,
  todayInheritedLimit,
  type LimitDraft,
  type LimitScope,
} from "./dailyLimits";
import styles from "./DeckOptionsPanel.module.css";
import {
  optimizationStatusLabel,
  presetOptionsSaveError,
} from "./deckOptionsStatus";
import {
  PresetRescheduleDialog,
  type PresetRescheduleTarget,
} from "./PresetRescheduleDialog";
import {
  formatSteps,
  parseStepField,
  type StepField,
} from "./steps";

interface PresetDraft {
  desired_retention: string;
  new_per_day: string;
  reviews_per_day: string;
  learning_steps: string;
  relearning_steps: string;
  maximum_interval: string;
  enable_fuzzing: boolean;
}

type RetentionScope = "preset" | "deck";

function optionDraftFrom(options: PresetOptionsOut) {
  return {
    leechThreshold: String(options.leech_threshold),
    leechAction: options.leech_action,
    maxAnswerSeconds: String(options.max_answer_seconds),
    showTimer: options.show_timer,
    stopTimerOnAnswer: options.stop_timer_on_answer,
    autoQuestionSeconds: String(options.auto_advance_question_seconds),
    autoAnswerSeconds: String(options.auto_advance_answer_seconds),
    autoQuestionAction: options.auto_advance_question_action,
    autoAnswerAction: options.auto_advance_answer_action,
    newGatherOrder: options.new_gather_order,
    newSortOrder: options.new_sort_order,
    newReviewOrder: options.new_review_order,
    interdayOrder: options.interday_order,
    reviewSortOrder: options.review_sort_order,
    buryNewSiblings: options.bury_new_siblings,
    buryReviewSiblings: options.bury_review_siblings,
    buryInterdayLearningSiblings: options.bury_interday_learning_siblings,
    newCardsIgnoreReviewLimit: options.new_cards_ignore_review_limit,
    limitsStartFromTop: options.limits_start_from_top,
    rescheduleOnChange: options.reschedule_on_change,
  };
}

function draftFrom(preset: PresetOut): PresetDraft {
  return {
    desired_retention: String(Math.round(preset.desired_retention * 100)),
    new_per_day: String(preset.new_per_day),
    reviews_per_day: String(preset.reviews_per_day),
    learning_steps: formatSteps(preset.learning_steps),
    relearning_steps: formatSteps(preset.relearning_steps),
    maximum_interval: String(preset.maximum_interval),
    enable_fuzzing: preset.enable_fuzzing,
  };
}

function todayLabel(timestamp: string | null): string {
  if (!timestamp) {
    return "never";
  }
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "never" : date.toLocaleDateString();
}

export function DeckOptionsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const deckId =
    instance.type === "deck-options" ? instance.config.deckId ?? "" : "";
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [statuses, setStatuses] = useState<PresetOptimizationStatusOut[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [draft, setDraft] = useState<PresetDraft | null>(null);
  const [presetOptions, setPresetOptions] = useState<PresetOptionsOut | null>(null);
  const [optionDraft, setOptionDraft] = useState<ReturnType<
    typeof optionDraftFrom
  > | null>(null);
  const [deckRetention, setDeckRetention] = useState("");
  const [branchImportance, setBranchImportance] = useState("5.0");
  const [retentionScope, setRetentionScope] =
    useState<RetentionScope>("preset");
  const [limitScope, setLimitScope] = useState<LimitScope>("preset");
  const [deckLimits, setDeckLimits] = useState<LimitDraft>({
    new_per_day: "",
    reviews_per_day: "",
  });
  const [todayLimits, setTodayLimits] = useState<LimitDraft>({
    new_per_day: "",
    reviews_per_day: "",
  });
  const [todayState, setTodayState] = useState<DeckDailyLimitsOut | null>(null);
  const [deckSettingsDirty, setDeckSettingsDirty] = useState(false);
  const [todayLimitsDirty, setTodayLimitsDirty] = useState(false);
  const todayDirtyRef = useRef(false);

  useEffect(() => {
    todayDirtyRef.current = todayLimitsDirty;
  }, [todayLimitsDirty]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<{
    field: StepField;
    message: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rescheduleTargets, setRescheduleTargets] = useState<
    PresetRescheduleTarget[] | null
  >(null);

  const load = useCallback(async () => {
    try {
      const [deckList, presetList] = await Promise.all([
        client.listDecks(),
        client.listPresets(),
      ]);
      setDecks(deckList);
      setPresets(presetList);
      setStatus("ready");
      setError(null);
      try {
        setStatuses(await client.listPresetOptimizationStatus());
      } catch {
        // An older library without the optimization table must still open the
        // rest of the options pane; the optimizer buttons report their own error.
        setStatuses([]);
      }
    } catch (caught) {
      setStatus("error");
      setError(
        caught instanceof Error ? caught.message : "Could not load deck options.",
      );
    }
  }, [client]);

  useEffect(() => {
    void load();
    const offs = [
      events.on("decks.changed", () => void load()),
      events.on("library.changed", () => void load()),
    ];
    return () => offs.forEach((off) => off());
  }, [events, load]);

  const deckById = useMemo(
    () => new Map(decks.map((item) => [item.deck_id, item])),
    [decks],
  );
  const deck = deckById.get(deckId);
  const preset = presets.find((item) => item.preset_id === selectedPresetId);
  const deckPreset = useMemo(
    () => presets.find((item) => item.preset_id === deck?.preset_id),
    [presets, deck?.preset_id],
  );

  useEffect(() => {
    if (!deck) {
      return;
    }
    setSelectedPresetId(deck.preset_id);
    setDeckRetention(
      deck.retention_override === null
        ? ""
        : String(Math.round(deck.retention_override * 100)),
    );
    setBranchImportance(deck.branch_importance.toFixed(1));
    setDeckLimits(deckDraftFrom(deck));
    setDeckSettingsDirty(false);
    setTodayLimitsDirty(false);
    setTodayState(null);
    setTodayLimits({ new_per_day: "", reviews_per_day: "" });
    // Reset only when the selected deck changes; background reloads must not
    // overwrite unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck?.deck_id]);

  useEffect(() => {
    if (preset) {
      setDraft(draftFrom(preset));
      setStepError(null);
    }
    // Reset only when the selected preset changes; background reloads must not
    // overwrite unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPresetId]);

  useEffect(() => {
    if (!selectedPresetId) {
      return;
    }
    // Drop the previous preset's options so a save can never PATCH stale
    // values onto the newly selected preset while this request is in flight.
    setPresetOptions(null);
    setOptionDraft(null);
    let active = true;
    void client
      .getPresetOptions(selectedPresetId)
      .then((options) => {
        if (!active) {
          return;
        }
        setPresetOptions(options);
        setOptionDraft(optionDraftFrom(options));
      })
      .catch((caught: unknown) => {
        if (!active) {
          return;
        }
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load preset options.",
        );
      });
    return () => {
      active = false;
    };
  }, [client, selectedPresetId]);

  useEffect(() => {
    if (!deck) {
      return;
    }
    let active = true;
    void client
      .getDeckTodayLimits(deck.deck_id)
      .then((limits) => {
        if (!active) {
          return;
        }
        setTodayState(limits);
        if (!todayDirtyRef.current) {
          setTodayLimits(todayDraftFrom(limits));
        }
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load today's limits.",
        ),
      );
    return () => {
      active = false;
    };
    // Fetch after the deck-priming effect, so its reset cannot clobber the row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, deck?.deck_id]);

  const usedBy = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of decks) {
      counts.set(item.preset_id, (counts.get(item.preset_id) ?? 0) + 1);
    }
    return counts;
  }, [decks]);

  const optimization = statuses.find(
    (item) => item.preset_id === selectedPresetId,
  );

  const descendants = useMemo(() => {
    if (!deck) {
      return [];
    }
    const children = new Map<string, string[]>();
    for (const item of decks) {
      if (item.parent_id) {
        const list = children.get(item.parent_id) ?? [];
        list.push(item.deck_id);
        children.set(item.parent_id, list);
      }
    }
    const found: string[] = [];
    const queue = [...(children.get(deck.deck_id) ?? [])];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      found.push(id);
      queue.push(...(children.get(id) ?? []));
    }
    return found;
  }, [deck, decks]);

  function update<K extends keyof PresetDraft>(key: K, value: PresetDraft[K]) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  function updateStep(field: StepField, value: string) {
    update(field === "learning" ? "learning_steps" : "relearning_steps", value);
    setStepError((current) => (current?.field === field ? null : current));
  }

  function updateOption<K extends keyof NonNullable<typeof optionDraft>>(
    key: K,
    value: NonNullable<typeof optionDraft>[K],
  ) {
    setOptionDraft((current) =>
      current ? { ...current, [key]: value } : current,
    );
  }

  async function assignPreset(presetId: string) {
    if (!deck) {
      return;
    }
    await client.updateDeck(deck.deck_id, { preset_id: presetId });
    events.emit("decks.changed", {});
    await load();
    void refreshTodayLimits();
  }

  async function refreshTodayLimits() {
    if (!deck) {
      return;
    }
    try {
      const limits = await client.getDeckTodayLimits(deck.deck_id);
      setTodayState(limits);
      if (!todayDirtyRef.current) {
        setTodayLimits(todayDraftFrom(limits));
      }
    } catch {
      // The panel still works from the deck/preset scopes if this read fails.
    }
  }

  async function promptReschedule(
    items: { presetId: string; name: string }[],
  ) {
    if (items.length === 0) {
      return;
    }
    try {
      const resolved = await Promise.all(
        items.map(async (item) => ({
          ...item,
          preview: await client.getPresetReschedulePreview(item.presetId),
        })),
      );
      const eligible = resolved.filter(
        (item) =>
          item.preview.reschedule_on_change &&
          item.preview.counts.review_scope > 0,
      );
      if (eligible.length === 0) {
        setMessage("No review cards need rescheduling for this change.");
        return;
      }
      setRescheduleTargets(eligible);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not prepare the reschedule.",
      );
    }
  }

  async function savePreset() {
    if (!preset || !draft) {
      return;
    }
    const parsedLearning = parseStepField("learning", draft.learning_steps);
    const parsedRelearning = parseStepField(
      "relearning",
      draft.relearning_steps,
    );
    if (!parsedLearning.ok) {
      setStepError({ field: "learning", message: parsedLearning.error });
      setError(null);
      setMessage(null);
      return;
    }
    if (!parsedRelearning.ok) {
      setStepError({ field: "relearning", message: parsedRelearning.error });
      setError(null);
      setMessage(null);
      return;
    }
    const learning = parsedLearning.steps;
    const relearning = parsedRelearning.steps;
    const retention = Number(draft.desired_retention);
    const retentionChanged =
      Math.round(preset.desired_retention * 100) !== retention;
    if (!presetOptions || !optionDraft) {
      setError(
        presetOptionsSaveError(preset.preset_id, presetOptions) ??
          "Preset options have not loaded yet. Nothing was saved; try again in a moment.",
      );
      setMessage(null);
      return;
    }
    const optionsError = presetOptionsSaveError(
      preset.preset_id,
      presetOptions,
    );
    if (optionsError) {
      setError(optionsError);
      setMessage(null);
      return;
    }
    setBusy(true);
    setError(null);
    setStepError(null);
    setMessage(null);
    try {
      const updated = await client.updatePreset(preset.preset_id, {
        version: preset.version,
        desired_retention: retention / 100,
        new_per_day: Number(draft.new_per_day),
        reviews_per_day: Number(draft.reviews_per_day),
        learning_steps: learning,
        relearning_steps: relearning,
        maximum_interval: Number(draft.maximum_interval),
        enable_fuzzing: draft.enable_fuzzing,
      });
      const nextOptions = await client.updatePresetOptions(
        preset.preset_id,
        {
          version: presetOptions.version,
          leech_threshold: Number(optionDraft.leechThreshold),
          leech_action: optionDraft.leechAction,
          max_answer_seconds: Number(optionDraft.maxAnswerSeconds),
          show_timer: optionDraft.showTimer,
          stop_timer_on_answer: optionDraft.stopTimerOnAnswer,
          auto_advance_question_seconds: Number(optionDraft.autoQuestionSeconds),
          auto_advance_answer_seconds: Number(optionDraft.autoAnswerSeconds),
          auto_advance_question_action: optionDraft.autoQuestionAction,
          auto_advance_answer_action: optionDraft.autoAnswerAction,
          new_gather_order: optionDraft.newGatherOrder,
          new_sort_order: optionDraft.newSortOrder,
          new_review_order: optionDraft.newReviewOrder,
          interday_order: optionDraft.interdayOrder,
          review_sort_order: optionDraft.reviewSortOrder,
          bury_new_siblings: optionDraft.buryNewSiblings,
          bury_review_siblings: optionDraft.buryReviewSiblings,
          bury_interday_learning_siblings:
            optionDraft.buryInterdayLearningSiblings,
          new_cards_ignore_review_limit:
            optionDraft.newCardsIgnoreReviewLimit,
          limits_start_from_top: optionDraft.limitsStartFromTop,
          reschedule_on_change: optionDraft.rescheduleOnChange,
        },
      );
      setPresetOptions(nextOptions);
      setOptionDraft(optionDraftFrom(nextOptions));
      setPresets((current) =>
        current.map((item) =>
          item.preset_id === updated.preset_id ? updated : item,
        ),
      );
      setMessage(`Saved ${updated.name}.`);
      await load();
      void refreshTodayLimits();
      if (optionDraft.rescheduleOnChange && retentionChanged) {
        await promptReschedule([
          { presetId: updated.preset_id, name: updated.name },
        ]);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDeckSettings() {
    if (!deck) {
      return;
    }
    const parsedNew = parseOptionalLimit(deckLimits.new_per_day);
    if (!parsedNew.ok) {
      setError(parsedNew.error);
      return;
    }
    const parsedReviews = parseOptionalLimit(deckLimits.reviews_per_day);
    if (!parsedReviews.ok) {
      setError(parsedReviews.error);
      return;
    }
    const retentionText = deckRetention.trim();
    const retention =
      retentionText === ""
        ? null
        : Math.max(0.01, Math.min(0.99, Number(retentionText) / 100));
    if (retention !== null && !Number.isFinite(retention)) {
      setError("Retention override must be a number between 1 and 99.");
      return;
    }
    const importance = Number(branchImportance);
    if (!Number.isFinite(importance) || importance < 1 || importance > 9.9) {
      setError("Branch importance must be a number between 1.0 and 9.9.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await client.updateDeck(deck.deck_id, {
        new_per_day: parsedNew.value,
        reviews_per_day: parsedReviews.value,
        retention_override: retention,
        branch_importance: Math.max(1, Math.min(9.9, importance)),
      });
      setDeckLimits(deckDraftFrom(updated));
      setDeckRetention(
        updated.retention_override === null
          ? ""
          : String(Math.round(updated.retention_override * 100)),
      );
      setBranchImportance(updated.branch_importance.toFixed(1));
      setDeckSettingsDirty(false);
      setMessage("Saved deck settings.");
      events.emit("decks.changed", {});
      await load();
      void refreshTodayLimits();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save deck settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveTodayLimits() {
    if (!deck) {
      return;
    }
    const parsedNew = parseOptionalLimit(todayLimits.new_per_day);
    if (!parsedNew.ok) {
      setError(parsedNew.error);
      return;
    }
    const parsedReviews = parseOptionalLimit(todayLimits.reviews_per_day);
    if (!parsedReviews.ok) {
      setError(parsedReviews.error);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const limits = await client.setDeckTodayLimits(deck.deck_id, {
        new_per_day: parsedNew.value,
        reviews_per_day: parsedReviews.value,
      });
      setTodayState(limits);
      setTodayLimits(todayDraftFrom(limits));
      setTodayLimitsDirty(false);
      setMessage(
        parsedNew.value === null && parsedReviews.value === null
          ? "Cleared today's limits."
          : "Saved today's limits.",
      );
      events.emit("decks.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save today's limits.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function addPreset(mode: "new" | "clone") {
    if (!preset || !draft || !deck) {
      return;
    }
    let learning: number[] | null = null;
    let relearning: number[] | null = null;
    if (mode === "clone") {
      const parsedLearning = parseStepField("learning", draft.learning_steps);
      if (!parsedLearning.ok) {
        setStepError({ field: "learning", message: parsedLearning.error });
        setError(null);
        return;
      }
      const parsedRelearning = parseStepField(
        "relearning",
        draft.relearning_steps,
      );
      if (!parsedRelearning.ok) {
        setStepError({ field: "relearning", message: parsedRelearning.error });
        setError(null);
        return;
      }
      learning = parsedLearning.steps;
      relearning = parsedRelearning.steps;
    }
    setBusy(true);
    setError(null);
    setStepError(null);
    try {
      const created = await client.createPreset({
        name:
          mode === "clone"
            ? `${preset.name} copy`
            : `Preset ${presets.length + 1}`,
        desired_retention:
          mode === "clone" ? preset.desired_retention : 0.9,
        new_per_day: mode === "clone" ? preset.new_per_day : 20,
        reviews_per_day: mode === "clone" ? preset.reviews_per_day : 200,
        learning_steps: mode === "clone" ? learning : null,
        relearning_steps: mode === "clone" ? relearning : null,
        maximum_interval:
          mode === "clone" ? preset.maximum_interval : 36500,
        enable_fuzzing: mode === "clone" ? preset.enable_fuzzing : true,
      });
      await assignPreset(created.preset_id);
      setSelectedPresetId(created.preset_id);
      setMessage(`Created ${created.name}.`);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not create a preset.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function renamePreset() {
    if (!preset) {
      return;
    }
    const name = window.prompt("Rename preset", preset.name)?.trim();
    if (!name || name === preset.name) {
      return;
    }
    setBusy(true);
    try {
      const updated = await client.updatePreset(preset.preset_id, {
        version: preset.version,
        name,
      });
      setPresets((current) =>
        current.map((item) =>
          item.preset_id === updated.preset_id ? updated : item,
        ),
      );
      setMessage(`Renamed to ${updated.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not rename.");
    } finally {
      setBusy(false);
    }
  }

  async function removePreset() {
    if (!preset) {
      return;
    }
    if (!window.confirm(`Remove preset "${preset.name}"?`)) {
      return;
    }
    setBusy(true);
    try {
      await client.deletePreset(preset.preset_id);
      setMessage(`Removed ${preset.name}.`);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "This preset is still used by a deck. Reassign those decks first.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveToSubdecks() {
    if (!preset || !deck) {
      return;
    }
    if (descendants.length === 0) {
      setMessage("This deck has no subdecks.");
      return;
    }
    if (
      !window.confirm(
        `Assign "${preset.name}" to ${descendants.length} subdeck(s) and save this preset?`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await savePreset();
      for (const id of descendants) {
        await client.updateDeck(id, { preset_id: preset.preset_id });
      }
      events.emit("decks.changed", {});
      setMessage(`Applied to ${descendants.length} subdeck(s).`);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not update subdecks.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function optimizeCurrent() {
    if (!preset) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await client.optimizePreset(preset.preset_id);
      setMessage(
        result.status === "optimized"
          ? `Optimized ${preset.name} from ${result.review_count} reviews.`
          : (result.reason ?? "Optimization was skipped."),
      );
      await load();
      if (result.status === "optimized") {
        await promptReschedule([
          { presetId: preset.preset_id, name: preset.name },
        ]);
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Optimization failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function optimizeAll() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const results = await client.optimizeAllPresets();
      const optimized = results.filter((item) => item.status === "optimized");
      const skipped = results.filter((item) => item.status === "skipped");
      setMessage(
        `Optimized ${optimized.length} preset(s); skipped ${skipped.length}.`,
      );
      await load();
      if (optimized.length > 0) {
        await promptReschedule(
          optimized.map((item) => ({
            presetId: item.preset_id,
            name:
              item.preset?.name ??
              presets.find((entry) => entry.preset_id === item.preset_id)
                ?.name ??
              "Preset",
          })),
        );
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Optimization failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") {
    return <p className={styles.hint}>Loading deck options…</p>;
  }
  if (status === "error") {
    return <p className={styles.error}>{error}</p>;
  }
  if (!deck) {
    return <p className={styles.hint}>This deck no longer exists.</p>;
  }

  const statusLabel = optimizationStatusLabel(optimization);

  return (
    <>
      <section className={styles.panel} data-testid="deck-options-panel">
      <header className={styles.topbar}>
        <div>
          <h1 className={styles.title}>Options for {deckPathLabel(deck, deckById)}</h1>
          <p className={styles.subtitle}>
            Shared preset options; saving here updates every deck using it.
          </p>
        </div>
        <div className={styles.presetBar}>
          <select
            aria-label="Preset"
            value={selectedPresetId}
            onChange={(event) => {
              const next = event.target.value;
              setSelectedPresetId(next);
              void assignPreset(next);
            }}
            disabled={busy}
          >
            {presets.map((item) => (
              <option key={item.preset_id} value={item.preset_id}>
                {item.name} (used by {usedBy.get(item.preset_id) ?? 0} decks)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void savePreset()}
            disabled={busy || !draft}
          >
            Save preset
          </button>
          <HelpButton
            topic="decks"
            subject="Deck options"
            hint="Preset, daily limits, retention, learning steps, and subdeck options."
          />
          <details className={styles.menu}>
            <summary aria-label="Preset actions">⌄</summary>
            <div className={styles.menuList}>
              <button type="button" onClick={() => void addPreset("new")} disabled={busy}>
                Add preset
              </button>
              <button type="button" onClick={() => void addPreset("clone")} disabled={busy}>
                Clone preset
              </button>
              <button type="button" onClick={() => void renamePreset()} disabled={busy}>
                Rename preset
              </button>
              <button type="button" onClick={() => void removePreset()} disabled={busy}>
                Remove preset
              </button>
              <button type="button" onClick={() => void saveToSubdecks()} disabled={busy}>
                Save to all subdecks
              </button>
            </div>
          </details>
        </div>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      <div className={styles.sections}>
        <section className={styles.card}>
          <h2>Daily Limits</h2>
          <div className={styles.scopeTabs} role="tablist" aria-label="Daily limit scope">
            <button
              type="button"
              role="tab"
              aria-selected={limitScope === "preset"}
              className={limitScope === "preset" ? styles.scopeActive : undefined}
              onClick={() => setLimitScope("preset")}
            >
              Preset
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={limitScope === "deck"}
              className={limitScope === "deck" ? styles.scopeActive : undefined}
              onClick={() => setLimitScope("deck")}
            >
              This deck
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={limitScope === "today"}
              className={limitScope === "today" ? styles.scopeActive : undefined}
              onClick={() => setLimitScope("today")}
            >
              Today only
            </button>
          </div>

          {limitScope === "preset" ? (
            <>
              <label className={styles.row}>
                <span>New cards/day</span>
                <input
                  type="number"
                  min={0}
                  value={draft?.new_per_day ?? ""}
                  onChange={(event) => update("new_per_day", event.target.value)}
                />
              </label>
              <label className={styles.row}>
                <span>Maximum reviews/day</span>
                <input
                  type="number"
                  min={0}
                  value={draft?.reviews_per_day ?? ""}
                  onChange={(event) =>
                    update("reviews_per_day", event.target.value)
                  }
                />
              </label>
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={optionDraft?.limitsStartFromTop ?? false}
                  onChange={(event) =>
                    updateOption("limitsStartFromTop", event.target.checked)
                  }
                />
                <span>Limits start from top</span>
              </label>
              <p className={styles.note}>
                Off by default. A selected deck&apos;s limits always cap the total
                gathered from its subdecks, and each subdeck&apos;s own limit
                still caps its share. Turn this on so studying a subdeck also
                obeys every higher-level deck&apos;s daily limits.
              </p>
              <p className={styles.note}>
                Saving the preset updates every deck that uses it.
              </p>
            </>
          ) : null}

          {limitScope === "deck" ? (
            <>
              <label className={styles.row}>
                <span>New cards/day</span>
                <input
                  type="number"
                  min={0}
                  value={deckLimits.new_per_day}
                  placeholder={limitText(deckInheritedLimit("new", deckPreset))}
                  onChange={(event) => {
                    setDeckLimits((current) => ({
                      ...current,
                      new_per_day: event.target.value,
                    }));
                    setDeckSettingsDirty(true);
                  }}
                />
              </label>
              <label className={styles.row}>
                <span>Maximum reviews/day</span>
                <input
                  type="number"
                  min={0}
                  value={deckLimits.reviews_per_day}
                  placeholder={limitText(
                    deckInheritedLimit("reviews", deckPreset),
                  )}
                  onChange={(event) => {
                    setDeckLimits((current) => ({
                      ...current,
                      reviews_per_day: event.target.value,
                    }));
                    setDeckSettingsDirty(true);
                  }}
                />
              </label>
              <p className={styles.note}>
                Blank inherits the preset. A deck&apos;s limits apply to cards
                directly in it; studying that deck with subdecks also caps the
                whole set at its limits.
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  onClick={() => void saveDeckSettings()}
                  disabled={busy || !deckSettingsDirty}
                >
                  Save deck settings
                </button>
              </div>
            </>
          ) : null}

          {limitScope === "today" ? (
            <>
              <label className={styles.row}>
                <span>New cards/day</span>
                <input
                  type="number"
                  min={0}
                  value={todayLimits.new_per_day}
                  placeholder={limitText(
                    todayInheritedLimit(todayState, "new") ??
                      deckInheritedLimit("new", deckPreset),
                  )}
                  onChange={(event) => {
                    setTodayLimits((current) => ({
                      ...current,
                      new_per_day: event.target.value,
                    }));
                    setTodayLimitsDirty(true);
                  }}
                />
              </label>
              <label className={styles.row}>
                <span>Maximum reviews/day</span>
                <input
                  type="number"
                  min={0}
                  value={todayLimits.reviews_per_day}
                  placeholder={limitText(
                    todayInheritedLimit(todayState, "reviews") ??
                      deckInheritedLimit("reviews", deckPreset),
                  )}
                  onChange={(event) => {
                    setTodayLimits((current) => ({
                      ...current,
                      reviews_per_day: event.target.value,
                    }));
                    setTodayLimitsDirty(true);
                  }}
                />
              </label>
              {todayState ? (
                <p className={styles.note}>
                  Effective today: {todayState.new_per_day} new/day and{" "}
                  {todayState.reviews_per_day} reviews/day (
                  {todayState.new_source} / {todayState.reviews_source}).
                </p>
              ) : null}
              <p className={styles.note}>
                The day's total cap. It is ignored when the study day advances.
                Blank means no override.
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  onClick={() => void saveTodayLimits()}
                  disabled={busy || !todayLimitsDirty}
                >
                  Save today's limits
                </button>
              </div>
            </>
          ) : null}
        </section>

        <section className={styles.card}>
          <h2>New Cards</h2>
          <label className={styles.row}>
            <span>Learning steps</span>
            <input
              value={draft?.learning_steps ?? ""}
              placeholder="1m 10m"
              aria-invalid={stepError?.field === "learning"}
              aria-describedby={
                stepError?.field === "learning"
                  ? "learning-steps-error"
                  : undefined
              }
              onChange={(event) => updateStep("learning", event.target.value)}
            />
          </label>
          {stepError?.field === "learning" ? (
            <p
              className={styles.fieldError}
              id="learning-steps-error"
              role="alert"
            >
              {stepError.message}
            </p>
          ) : null}
          <p className={styles.note}>Graduating and easy intervals are SM-2 only; FSRS controls them.</p>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={optionDraft?.newCardsIgnoreReviewLimit ?? true}
              onChange={(event) =>
                updateOption("newCardsIgnoreReviewLimit", event.target.checked)
              }
            />
            <span>New cards ignore review limit</span>
          </label>
          <p className={styles.note}>
            On by default. The new and review allowances stay independent. Turn
            it off to cap a deck&apos;s new cards at its remaining review slots
            for the day, so a deck introduces no new cards once its review
            allowance is used up. Today-only, deck, and preset limits all
            resolve first; the cap applies when a session or queue is planned.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Lapses</h2>
          <label className={styles.row}>
            <span>Relearning steps</span>
            <input
              value={draft?.relearning_steps ?? ""}
              placeholder="10m"
              aria-invalid={stepError?.field === "relearning"}
              aria-describedby={
                stepError?.field === "relearning"
                  ? "relearning-steps-error"
                  : undefined
              }
              onChange={(event) =>
                updateStep("relearning", event.target.value)
              }
            />
          </label>
          {stepError?.field === "relearning" ? (
            <p
              className={styles.fieldError}
              id="relearning-steps-error"
              role="alert"
            >
              {stepError.message}
            </p>
          ) : null}
          <label className={styles.row}>
            <span>Leech threshold</span>
            <input
              type="number"
              min={0}
              max={100}
              value={optionDraft?.leechThreshold ?? "8"}
              onChange={(event) =>
                updateOption("leechThreshold", event.target.value)
              }
            />
          </label>
          <label className={styles.row}>
            <span>Leech action</span>
            <select
              value={optionDraft?.leechAction ?? "tag"}
              onChange={(event) =>
                updateOption(
                  "leechAction",
                  event.target.value as "tag" | "suspend",
                )
              }
            >
              <option value="tag">Tag Only</option>
              <option value="suspend">Suspend Card</option>
            </select>
          </label>
          <p className={styles.note}>
            Tag Only adds a “leech” tag to the note. Suspend removes the card from
            every queue until it is unsuspended.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Display Order</h2>
          <label className={styles.row}>
            <span>New card gather order</span>
            <select
              value={optionDraft?.newGatherOrder ?? "random_notes"}
              onChange={(event) =>
                updateOption(
                  "newGatherOrder",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["newGatherOrder"],
                )
              }
            >
              <option value="deck">Deck</option>
              <option value="deck_random_notes">Deck, then random notes</option>
              <option value="ascending_position">Ascending position</option>
              <option value="descending_position">Descending position</option>
              <option value="random_notes">Random notes</option>
              <option value="random_cards">Random cards</option>
            </select>
          </label>
          <label className={styles.row}>
            <span>New card sort order</span>
            <select
              value={optionDraft?.newSortOrder ?? "order_gathered"}
              onChange={(event) =>
                updateOption(
                  "newSortOrder",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["newSortOrder"],
                )
              }
            >
              <option value="card_type_order">Card type, then order gathered</option>
              <option value="order_gathered">Order gathered</option>
              <option value="card_type_random">Card type, then random</option>
              <option value="random_note_card_type">Random note, then card type</option>
              <option value="random">Random</option>
            </select>
          </label>
          <label className={styles.row}>
            <span>New/review order</span>
            <select
              value={optionDraft?.newReviewOrder ?? "after"}
              onChange={(event) =>
                updateOption(
                  "newReviewOrder",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["newReviewOrder"],
                )
              }
            >
              <option value="mix">Mix with reviews</option>
              <option value="before">Show before reviews</option>
              <option value="after">Show after reviews</option>
            </select>
          </label>
          <label className={styles.row}>
            <span>Interday learning/review order</span>
            <select
              value={optionDraft?.interdayOrder ?? "before"}
              onChange={(event) =>
                updateOption(
                  "interdayOrder",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["interdayOrder"],
                )
              }
            >
              <option value="mix">Mix with reviews</option>
              <option value="before">Show before reviews</option>
              <option value="after">Show after reviews</option>
            </select>
          </label>
          <label className={styles.row}>
            <span>Review sort order</span>
            <select
              value={optionDraft?.reviewSortOrder ?? "due_random"}
              onChange={(event) =>
                updateOption(
                  "reviewSortOrder",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["reviewSortOrder"],
                )
              }
            >
              <option value="due_random">Due date, then random</option>
              <option value="due_deck">Due date, then deck</option>
              <option value="deck_due">Deck, then due date</option>
              <option value="ascending_intervals">Ascending intervals</option>
              <option value="descending_intervals">Descending intervals</option>
              <option value="easy_first">Easy cards first</option>
              <option value="difficult_first">Difficult cards first</option>
              <option value="ascending_retrievability">Ascending retrievability</option>
              <option value="descending_retrievability">Descending retrievability</option>
              <option value="random">Random</option>
              <option value="order_added">Order added</option>
              <option value="latest_added">Latest added first</option>
            </select>
          </label>
          <p className={styles.note}>
            These preset defaults apply only when the review scope is exactly
            one deck with no tag, group, query, or explicit-card filter. Every
            other scope keeps the session's category and importance ordering.
          </p>
        </section>

        <section className={styles.card}>
          <h2>FSRS</h2>
          <div
            className={styles.scopeTabs}
            role="tablist"
            aria-label="Retention scope"
          >
            <button
              type="button"
              role="tab"
              aria-selected={retentionScope === "preset"}
              className={
                retentionScope === "preset" ? styles.scopeActive : undefined
              }
              onClick={() => setRetentionScope("preset")}
            >
              Preset
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={retentionScope === "deck"}
              className={
                retentionScope === "deck" ? styles.scopeActive : undefined
              }
              onClick={() => setRetentionScope("deck")}
            >
              This deck
            </button>
          </div>
          {retentionScope === "preset" ? (
            <>
              <label className={styles.row}>
                <span>Desired retention</span>
                <span className={styles.percentInput}>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={draft?.desired_retention ?? ""}
                    onChange={(event) =>
                      update("desired_retention", event.target.value)
                    }
                  />
                  %
                </span>
              </label>
              <p className={styles.note}>
                Saving the preset updates every deck that uses it.
              </p>
            </>
          ) : (
            <>
              <label className={styles.row}>
                <span>Desired retention</span>
                <span className={styles.percentInput}>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={deckRetention}
                    placeholder={
                      deckPreset
                        ? String(Math.round(deckPreset.desired_retention * 100))
                        : "90"
                    }
                    onChange={(event) => {
                      setDeckRetention(event.target.value);
                      setDeckSettingsDirty(true);
                    }}
                  />
                  %
                </span>
              </label>
              <p className={styles.note}>
                Blank inherits the preset. Saved with this deck’s daily limits
                and importance by <strong>Save deck settings</strong> in the
                Daily Limits card.
              </p>
            </>
          )}
          <div className={styles.parameters}>
            <span>FSRS parameters</span>
            <code>
              {preset ? preset.parameters.map((value) => value.toFixed(4)).join(", ") : ""}
            </code>
          </div>
          <div className={styles.optimization}>
            <div>
              <strong>{statusLabel}</strong>
              <p className={styles.note}>
                {optimization
                  ? `${optimization.review_count} reviews across ${optimization.card_count} cards; last optimized ${todayLabel(optimization.last_optimized_at)}.`
                  : "No optimization recorded yet."}
              </p>
            </div>
            <div className={styles.actions}>
              <button type="button" onClick={() => void optimizeCurrent()} disabled={busy}>
                Optimize Current Preset
              </button>
              <button type="button" onClick={() => void optimizeAll()} disabled={busy}>
                Optimize All Presets
              </button>
            </div>
          </div>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={optionDraft?.rescheduleOnChange ?? false}
              onChange={(event) =>
                updateOption("rescheduleOnChange", event.target.checked)
              }
              disabled={!optionDraft}
            />
            <span>Reschedule cards on change</span>
          </label>
          <p className={styles.note}>
            When on, changing desired retention or optimizing the preset offers
            to replay every review card's history under this preset and update
            its due date. Only review-state cards are replayed; suspended and
            buried cards are skipped. No review entries are created.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Importance</h2>
          <label className={styles.row}>
            <span>Branch importance</span>
            <input
              type="number"
              min={1}
              max={9.9}
              step={0.1}
              value={branchImportance}
              onChange={(event) => {
                setBranchImportance(event.target.value);
                setDeckSettingsDirty(true);
              }}
            />
          </label>
          <p className={styles.note}>
            Saved by Save deck settings in the Daily Limits card. Branch
            importance weights a first-level subdeck among its siblings (5.0 is
            neutral). The deck you are studying uses its own value only when
            you study its parent; cards directly in the studied deck use 5.0.
            It composes only for a single-deck scope with no tag, group, query,
            or explicit-card filter, and weighted sets order by card importance
            alone. Notes and cards without their own tier fall back to the
            global c default.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Burying</h2>
          {(
            [
              [
                "Bury new siblings",
                "buryNewSiblings",
                "Hide the other new cards of the same note after its first grade.",
              ],
              [
                "Bury review siblings",
                "buryReviewSiblings",
                "Hide the other review cards of the same note after its first grade.",
              ],
              [
                "Bury interday learning siblings",
                "buryInterdayLearningSiblings",
                "Hide learning siblings last seen on an earlier study day after its first grade.",
              ],
            ] as const
          ).map(([label, key, help]) => (
            <label className={styles.checkRow} key={key}>
              <input
                type="checkbox"
                checked={optionDraft?.[key] ?? false}
                onChange={(event) => updateOption(key, event.target.checked)}
              />
              <span>{label}</span>
              <span className={styles.note}>{help}</span>
            </label>
          ))}
          <p className={styles.note}>
            Burying applies only to the first grade of each sibling pair in a
            study day. Buried cards return the next day, and undoing the review
            that hid them brings them back immediately.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Timers and Auto Advance</h2>
          <label className={styles.row}>
            <span>Maximum answer seconds</span>
            <input
              type="number"
              min={0}
              value={optionDraft?.maxAnswerSeconds ?? "60"}
              onChange={(event) =>
                updateOption("maxAnswerSeconds", event.target.value)
              }
            />
          </label>
          <p className={styles.note}>
            Caps the answer time recorded with a review. The Review panel
            applies the cap; the server stores the resulting duration.
          </p>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={optionDraft?.showTimer ?? false}
              onChange={(event) =>
                updateOption("showTimer", event.target.checked)
              }
            />
            <span>Show on-screen timer</span>
          </label>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={optionDraft?.stopTimerOnAnswer ?? true}
              onChange={(event) =>
                updateOption("stopTimerOnAnswer", event.target.checked)
              }
            />
            <span>Stop timer on answer</span>
          </label>
          <label className={styles.row}>
            <span>Seconds to show question for</span>
            <input
              type="number"
              min={0}
              step="0.5"
              value={optionDraft?.autoQuestionSeconds ?? "0"}
              onChange={(event) =>
                updateOption("autoQuestionSeconds", event.target.value)
              }
            />
          </label>
          <label className={styles.row}>
            <span>Seconds to show answer for</span>
            <input
              type="number"
              min={0}
              step="0.5"
              value={optionDraft?.autoAnswerSeconds ?? "0"}
              onChange={(event) =>
                updateOption("autoAnswerSeconds", event.target.value)
              }
            />
          </label>
          <label className={styles.row}>
            <span>Question action</span>
            <select
              value={optionDraft?.autoQuestionAction ?? "show_answer"}
              onChange={(event) =>
                updateOption(
                  "autoQuestionAction",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["autoQuestionAction"],
                )
              }
            >
              <option value="show_answer">Show Answer</option>
              <option value="show_reminder">Show Reminder</option>
            </select>
          </label>
          <label className={styles.row}>
            <span>Answer action</span>
            <select
              value={optionDraft?.autoAnswerAction ?? "answer_good"}
              onChange={(event) =>
                updateOption(
                  "autoAnswerAction",
                  event.target.value as NonNullable<
                    typeof optionDraft
                  >["autoAnswerAction"],
                )
              }
            >
              <option value="answer_again">Answer Again</option>
              <option value="answer_hard">Answer Hard</option>
              <option value="answer_good">Answer Good</option>
              <option value="show_reminder">Show Reminder</option>
            </select>
          </label>
          <p className={styles.note}>
            Auto advance starts when the question or answer seconds are
            non-zero. Show Reminder displays a reminder and waits for you: it
            never reveals the answer or rates the card, and a multiple-choice
            card never reveals itself on a timer.
          </p>
        </section>

        <section className={styles.card}>
          <h2>Advanced</h2>
          <label className={styles.row}>
            <span>Maximum interval (days)</span>
            <input
              type="number"
              min={1}
              value={draft?.maximum_interval ?? ""}
              onChange={(event) =>
                update("maximum_interval", event.target.value)
              }
            />
          </label>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={draft?.enable_fuzzing ?? false}
              onChange={(event) => update("enable_fuzzing", event.target.checked)}
            />
            <span>Enable fuzzing</span>
          </label>
          <p className={styles.note}>Starting ease, easy bonus, interval modifier, hard interval, and new interval are SM-2 only. Custom scheduling is not available.</p>
        </section>

        <section className={styles.card}>
          <h2>Audio</h2>
          <label className={styles.checkRow}>
            <input type="checkbox" disabled />
            <span>Don't play audio automatically</span>
          </label>
          <label className={styles.checkRow}>
            <input type="checkbox" disabled />
            <span>Skip question when replaying answer</span>
          </label>
          <p className={styles.note}>Inactive for now; cards will gain audio fields later.</p>
        </section>

        <section className={styles.card}>
          <h2>Easy Days</h2>
          <p className={styles.note}>
            Deferred until fsrs-core owns weekday load reduction. This pane reserves the space.
          </p>
        </section>
      </div>
      </section>
      {rescheduleTargets ? (
        <PresetRescheduleDialog
          targets={rescheduleTargets}
          client={client}
          onClose={() => setRescheduleTargets(null)}
          onFinished={() => {
            events.emit("cards.changed", {});
            void refreshTodayLimits();
          }}
        />
      ) : null}
    </>
  );
}
