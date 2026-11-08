/*
 * Runs before the workbench bundle paints, so a stored light or community
 * theme does not flash the default dark background on reload. The app's
 * theme module validates the value again and keeps it in sync afterwards.
 * The storage key and "system" sentinel are mirrored in src/theme/theme.ts.
 */
(function () {
  try {
    var raw = window.localStorage.getItem("fsrs-cards.theme.v1");
    if (!raw) {
      return;
    }
    var theme =
      raw === "system"
        ? window.matchMedia &&
          window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : raw;
    if (/^[a-z0-9-]+$/.test(theme)) {
      document.documentElement.dataset.theme = theme;
    }
  } catch {
    // Storage can be unavailable; the bundle applies the default theme.
  }
})();
