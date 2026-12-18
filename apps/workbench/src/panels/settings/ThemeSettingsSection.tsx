import { useEffect, useState } from "react";

import {
  applyTheme,
  filterThemeOptions,
  loadThemeChoice,
  saveThemeChoice,
  systemTheme,
  THEME_GROUPS,
  themeLabel,
  themeToneCount,
  type ResolvedTheme,
  type ThemeChoice,
  type ThemeToneFilter,
} from "../../theme/theme";
import styles from "./SettingsPanel.module.css";

const TONE_FILTERS: ReadonlyArray<{ id: ThemeToneFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

/**
 * Theme picker. Each preview nests the real `data-theme` attribute, so its
 * miniature uses the same tokens as the rest of the workbench. The tone tabs
 * and search narrow the grouped gallery without changing the saved choice.
 */
export function ThemeSettingsSection() {
  const [choice, setChoice] = useState<ThemeChoice>(() => loadThemeChoice());
  const [systemResolved, setSystemResolved] = useState<ResolvedTheme>(() =>
    systemTheme(),
  );
  const [tone, setTone] = useState<ThemeToneFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const media = globalThis.matchMedia?.("(prefers-color-scheme: light)");
    if (!media) {
      return;
    }
    const onChange = () => setSystemResolved(systemTheme());
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    function syncFromStorage() {
      setChoice(loadThemeChoice());
      setSystemResolved(systemTheme());
    }
    window.addEventListener("storage", syncFromStorage);
    return () => window.removeEventListener("storage", syncFromStorage);
  }, []);

  function choose(next: ThemeChoice) {
    const saved = saveThemeChoice(next);
    applyTheme(saved);
    setChoice(saved);
  }

  const active: ResolvedTheme =
    choice === "system" ? systemResolved : choice;
  const activeLabel = themeLabel(choice);
  const visible = filterThemeOptions(tone, query);
  const visibleGroups = THEME_GROUPS.map((group) => ({
    group,
    options: visible.filter((option) => option.group === group),
  })).filter((entry) => entry.options.length > 0);

  return (
    <section className={styles.block} data-testid="theme-settings">
      <h2>Theme</h2>
      <p className={styles.hint}>
        Choose a color theme for this browser profile. It applies immediately to
        every open window and never changes the library or the scheduler.
      </p>

      <div className={styles.themeToolbar}>
        <div
          className={styles.themeToneTabs}
          role="group"
          aria-label="Filter themes by tone"
        >
          {TONE_FILTERS.map((filter) => {
            const activeFilter = filter.id === tone;
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={activeFilter}
                className={
                  activeFilter
                    ? `${styles.themeToneTab} ${styles.themeToneTabActive}`
                    : styles.themeToneTab
                }
                data-testid={`theme-filter-${filter.id}`}
                onClick={() => setTone(filter.id)}
              >
                {filter.label}
                <span className={styles.themeToneCount}>
                  {themeToneCount(filter.id)}
                </span>
              </button>
            );
          })}
        </div>
        <input
          type="search"
          className={styles.themeSearch}
          value={query}
          placeholder="Search themes"
          aria-label="Search themes"
          data-testid="theme-search"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {visibleGroups.length === 0 ? (
        <p className={styles.themeEmpty}>No themes match this filter.</p>
      ) : (
        <div className={styles.themeGroups}>
          {visibleGroups.map(({ group, options }) => (
            <div key={group}>
              <h3 className={styles.themeGroupTitle}>
                {group}
                <span className={styles.themeGroupCount}>{options.length}</span>
              </h3>
              <div className={styles.themeGrid} role="group" aria-label={`${group} themes`}>
                {options.map((option) => {
                  const selected = option.id === choice;
                  const previewTheme: ResolvedTheme =
                    option.id === "system" ? systemResolved : option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      className={
                        selected
                          ? `${styles.themeCard} ${styles.themeCardSelected}`
                          : styles.themeCard
                      }
                      data-testid={`theme-${option.id}`}
                      onClick={() => choose(option.id)}
                    >
                      <span
                        className={styles.themePreview}
                        data-theme={previewTheme}
                        aria-hidden="true"
                      >
                        <span className={styles.previewTitleBar} />
                        <span className={styles.previewSidebar} />
                        <span className={styles.previewMain}>
                          <span className={styles.previewLineWide} />
                          <span className={styles.previewLine} />
                          <span className={styles.previewAccent} />
                        </span>
                      </span>
                      <span className={styles.themeText}>
                        <span className={styles.themeName}>
                          {option.label}
                          {selected ? (
                            <span className={styles.themeCheck} aria-hidden="true">
                              ✓
                            </span>
                          ) : null}
                        </span>
                        <span className={styles.themeDescription}>
                          {option.description}
                          {option.id === "system"
                            ? ` Currently ${systemResolved}.`
                            : ""}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className={styles.hint} aria-live="polite">
        Active theme: {activeLabel}
        {choice === "system" ? ` (${active})` : ""}.
      </p>
    </section>
  );
}
