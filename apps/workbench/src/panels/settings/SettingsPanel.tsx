import type {
  PresetOut,
  PriorityLabelOut,
  SettingsOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import { BackupsSection } from "./BackupsSection";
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

export function SettingsPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const [settings, setSettings] = useState<SettingsOut | null>(null);
  const [presets, setPresets] = useState<PresetOut[]>([]);
  const [labels, setLabels] = useState<PriorityLabelOut[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PresetDraft>>({});
  const [timezone, setTimezone] = useState("UTC");
  const [dayStart, setDayStart] = useState(4);
  const [defaultPreset, setDefaultPreset] = useState("");
  const [retentionChoices, setRetentionChoices] = useState<Array<number | null>>([
    80, 85, 90, 95, 97,
  ]);
  const [newPreset, setNewPreset] = useState<PresetDraft>({
    name: "New preset",
    desired_retention: 0.9,
    new_per_day: 20,
    reviews_per_day: 200,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [settingsResult, presetResult, labelResult] = await Promise.all([
        client.getSettings(),
        client.listPresets(),
        client.listPriorityLabels(),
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
      setLabels(labelResult);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load settings.");
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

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

  async function saveLabels() {
    setBusy(true);
    try {
      const saved = await client.savePriorityLabels({
        labels: labels.map((label) => ({
          priority: label.priority,
          label: label.label,
        })),
      });
      setLabels(saved);
      setMessage("Priority labels saved.");
      setError(null);
      events.emit("settings.changed", {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save labels.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="settings-panel" aria-label={instance.title}>
      <header className={styles.header}>
        <div>
          <h1>Settings</h1>
          <p>Study calendar, presets, daily limits, card retention choices, and priority labels.</p>
        </div>
        <button className={styles.ghost} type="button" onClick={() => void load()}>
          Refresh
        </button>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      <section className={styles.block}>
        <h2>Study calendar</h2>
        <div className={styles.row}>
          <label>
            IANA timezone
            <input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
          </label>
          <label>
            Day starts at hour
            <input
              type="number"
              min={0}
              max={23}
              value={dayStart}
              onChange={(event) => setDayStart(Number(event.target.value))}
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
                    <input
                      type="number"
                      step="0.01"
                      min={0.01}
                      max={0.99}
                      value={draft.desired_retention}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [preset.preset_id]: {
                            ...draft,
                            desired_retention: Number(event.target.value),
                          },
                        }))
                      }
                    />
                  </label>
                  <label>
                    New/day
                    <input
                      type="number"
                      min={0}
                      value={draft.new_per_day}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [preset.preset_id]: {
                            ...draft,
                            new_per_day: Number(event.target.value),
                          },
                        }))
                      }
                    />
                  </label>
                  <label>
                    Reviews/day
                    <input
                      type="number"
                      min={0}
                      value={draft.reviews_per_day}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [preset.preset_id]: {
                            ...draft,
                            reviews_per_day: Number(event.target.value),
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
            <input
              type="number"
              step="0.01"
              value={newPreset.desired_retention}
              onChange={(event) =>
                setNewPreset({
                  ...newPreset,
                  desired_retention: Number(event.target.value),
                })
              }
            />
          </label>
          <label>
            New/day
            <input
              type="number"
              value={newPreset.new_per_day}
              onChange={(event) =>
                setNewPreset({ ...newPreset, new_per_day: Number(event.target.value) })
              }
            />
          </label>
          <label>
            Reviews/day
            <input
              type="number"
              value={newPreset.reviews_per_day}
              onChange={(event) =>
                setNewPreset({
                  ...newPreset,
                  reviews_per_day: Number(event.target.value),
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
        <h2>Priority labels</h2>
        <div className={styles.labels}>
          {labels.map((label, index) => (
            <label key={label.priority}>
              {label.priority}
              <input
                value={label.label}
                onChange={(event) =>
                  setLabels((current) =>
                    current.map((item, position) =>
                      position === index ? { ...item, label: event.target.value } : item,
                    ),
                  )
                }
              />
            </label>
          ))}
        </div>
        <button className={styles.primary} type="button" onClick={() => void saveLabels()} disabled={busy}>
          Save labels
        </button>
      </section>

      <BackupsSection />
    </section>
  );
}
