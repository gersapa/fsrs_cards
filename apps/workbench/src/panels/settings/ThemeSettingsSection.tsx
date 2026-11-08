import { useEffect, useState } from "react";

import {
  applyTheme,
  loadThemeChoice,
  saveThemeChoice,
  systemTheme,
  THEME_GROUPS,
  THEME_OPTIONS,
  themeLabel,
  type ResolvedTheme,
  type ThemeChoice,
} from "../../theme/theme";
import styles from "./SettingsPanel.module.css";

/**
 * Theme picker. Each preview nests the real `data-theme` attribute, so its
 * miniature uses the same tokens as the rest of the workbench.
 */
export function ThemeSettingsSection() {
  const [choice, setChoice] = useState<ThemeChoice>(() => loadThemeChoice());
  const [systemResolved, setSystemResolved] = useState<ResolvedTheme>(() =>
    systemTheme(),
  );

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

  return (
    <section className={styles.block} data-testid="theme-settings">
      <h2>Theme</h2>
      <p className={styles.hint}>
        Choose a color theme for this browser profile. It applies immediately to
        every open window and never changes the library or the scheduler.
      </p>

      <div className={styles.themeGroups}>
        {THEME_GROUPS.map((group) => (
          <div key={group}>
            <h3 className={styles.themeGroupTitle}>{group}</h3>
            <div className={styles.themeGrid} role="group" aria-label={`${group} themes`}>
              {THEME_OPTIONS.filter((option) => option.group === group).map(
                (option) => {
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
                },
              )}
            </div>
          </div>
        ))}
      </div>

      <p className={styles.hint} aria-live="polite">
        Active theme: {activeLabel}
        {choice === "system" ? ` (${active})` : ""}.
      </p>
    </section>
  );
}
