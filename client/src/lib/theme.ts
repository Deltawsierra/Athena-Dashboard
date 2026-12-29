export type Theme = "light" | "dark";

const STORAGE_KEY = "theme";

export function getStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage can be unavailable (private mode); fall through to the default.
  }
  // Dark, unless somebody has chosen otherwise on this machine: it is a console for a watch, and the watch is
  // often at night. Both themes are drawn and measured alike (client/src/styles/athena.css).
  return "dark";
}

export function setTheme(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Preference is not persisted, but the current page still applies it.
  }
}

/** Said on the page whenever the theme changes, so everything that shows which one is on shows the new one. */
export const THEME_CHANGED = "athena-theme-changed";

/** Change the theme with a short cross-fade, where the browser has one and motion is welcome. The stop has none (styles/house.css). */
export function switchTheme(theme: Theme): void {
  const change = () => {
    setTheme(theme);
    window.dispatchEvent(new Event(THEME_CHANGED));
  };
  const still = typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || typeof document.startViewTransition !== "function") change();
  else document.startViewTransition(change);
}

/**
 * Applies the theme chosen on this machine, or dark where none was: the
 * system's preference is not read (getStoredTheme says why). Called once at app
 * start so the login screen is themed too, not only the pages behind the
 * navigation bar.
 */
export function applyStoredTheme(): Theme {
  const theme = getStoredTheme();
  document.documentElement.classList.toggle("dark", theme === "dark");
  return theme;
}
