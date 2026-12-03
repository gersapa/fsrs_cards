import { useEffect, useState } from "react";

import {
  DEFAULT_SCHEDULING_TOOLS,
  PLANNED_SCHEDULING_SCOPES,
  PLANNED_SCHEDULING_TOOLS,
  SCHEDULING_SCOPE_IDS,
  SCHEDULING_SCOPE_LABELS,
  SCHEDULING_TOOL_IDS,
  SCHEDULING_TOOL_LABELS,
  loadSchedulingTools,
  saveSchedulingTools,
  subscribeSchedulingTools,
  type SchedulingScopeId,
  type SchedulingToolId,
  type SchedulingToolsPreferences,
} from "../../shell/schedulingToolsPreferences";
import styles from "./SettingsPanel.module.css";
import { NumberInput } from "../../shell/NumberInput";

export function SchedulingToolsSettingsSection() {
  const [prefs, setPrefs] = useState<SchedulingToolsPreferences>(loadSchedulingTools);

  useEffect(
    () => subscribeSchedulingTools(() => setPrefs(loadSchedulingTools())),
    [],
  );

  function update(
    change: (current: SchedulingToolsPreferences) => SchedulingToolsPreferences,
  ) {
    setPrefs(saveSchedulingTools(change(prefs)));
  }

  function toggleScope(id: SchedulingScopeId) {
    if (PLANNED_SCHEDULING_SCOPES.has(id)) {
      return;
    }
    update((current) => ({
      ...current,
      scopes: { ...current.scopes, [id]: !current.scopes[id] },
    }));
  }

  function toggleTool(id: SchedulingToolId) {
    if (PLANNED_SCHEDULING_TOOLS.has(id)) {
      return;
    }
    update((current) => ({
      ...current,
      tools: { ...current.tools, [id]: !current.tools[id] },
    }));
  }

  function toggleRescheduleOption(
    key: keyof SchedulingToolsPreferences["rescheduleOptions"],
  ) {
    update((current) => ({
      ...current,
      rescheduleOptions: {
        ...current.rescheduleOptions,
        [key]: !current.rescheduleOptions[key],
      },
    }));
  }

  return (
    <>
      <section className={styles.block} data-testid="scheduling-scope-settings">
        <h2>Allowed scopes</h2>
        <p className={styles.blockHint}>
          Choose where a scheduling tool may act. Only the scopes whose
          behaviour is integrated are shown; more appear as each characteristic
          lands.
        </p>
        <div className={styles.checkboxGrid}>
          {SCHEDULING_SCOPE_IDS.filter(
            (id) => !PLANNED_SCHEDULING_SCOPES.has(id),
          ).map((id) => (
            <label className={styles.checkbox} key={id}>
              <input
                type="checkbox"
                checked={prefs.scopes[id]}
                onChange={() => toggleScope(id)}
              />
              {SCHEDULING_SCOPE_LABELS[id]}
            </label>
          ))}
        </div>
        {!PLANNED_SCHEDULING_SCOPES.has("recent") ? (
          <label className={styles.threshold}>
            Recent days
            <NumberInput
              min={1}
              max={365}
              value={prefs.recentDays}
              fallback={DEFAULT_SCHEDULING_TOOLS.recentDays}
              onChange={(value) =>
                update((current) => ({
                  ...current,
                  recentDays: value,
                }))
              }
              disabled={!prefs.scopes.recent}
            />
          </label>
        ) : null}
      </section>

      <section className={styles.block} data-testid="scheduling-tool-settings">
        <h2>Tools</h2>
        <p className={styles.blockHint}>
          Reschedule and Steps stats are the native tools so far. The rest are
          listed now so you can see the full scope; each becomes available as
          its characteristic is integrated and decided.
        </p>
        <div className={styles.checkboxGrid}>
          {SCHEDULING_TOOL_IDS.map((id) => {
            const planned = PLANNED_SCHEDULING_TOOLS.has(id);
            return (
              <label className={styles.checkbox} key={id}>
                <input
                  type="checkbox"
                  checked={prefs.tools[id]}
                  onChange={() => toggleTool(id)}
                  disabled={planned}
                />
                {SCHEDULING_TOOL_LABELS[id]}
                {planned ? " (planned)" : ""}
              </label>
            );
          })}
        </div>
      </section>

      <section className={styles.block} data-testid="scheduling-option-settings">
        <h2>Reschedule options</h2>
        <p className={styles.blockHint}>
          These modify how a native reschedule chooses its due dates. They stay
          inactive until the matching behaviour is integrated.
        </p>
        <div className={styles.checkboxGrid}>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={prefs.rescheduleOptions.loadBalance}
              onChange={() => toggleRescheduleOption("loadBalance")}
            />
            Balance load by review count
          </label>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={prefs.rescheduleOptions.easyDays}
              onChange={() => toggleRescheduleOption("easyDays")}
            />
            Avoid easy days
          </label>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={prefs.rescheduleOptions.threshold}
              onChange={() => toggleRescheduleOption("threshold")}
            />
            Skip cards already near the optimal interval
          </label>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={prefs.rescheduleOptions.includeManualDue}
              onChange={() => toggleRescheduleOption("includeManualDue")}
            />
            Include cards with a manual due change
          </label>
        </div>
      </section>

      <section className={styles.block}>
        <h2>Manual due changes</h2>
        <p className={styles.blockHint}>
          Manual Reschedule moves a card to a date you choose. It does not create
          a review log; only a real repetition updates FSRS and the review
          history.
        </p>
        <button
          className={styles.ghost}
          type="button"
          onClick={() => setPrefs(saveSchedulingTools(DEFAULT_SCHEDULING_TOOLS))}
        >
          Reset to defaults
        </button>
      </section>
    </>
  );
}
