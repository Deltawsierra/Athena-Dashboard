import { SunMoon } from "lucide-react";
import { useEffect, useState } from "react";
import { THEME_CHANGED, getStoredTheme, switchTheme, type Theme } from "@/lib/theme";

export default function ThemeToggle() {
  // The theme itself is applied once at app start; this only reflects and flips it.
  const [theme, setThemeState] = useState<Theme>(() => getStoredTheme());
  useEffect(() => {
    const read = () => setThemeState(getStoredTheme());
    window.addEventListener(THEME_CHANGED, read);
    return () => window.removeEventListener(THEME_CHANGED, read);
  }, []);
  return (
    <button
      type="button"
      className="icon-button"
      onClick={() => switchTheme(theme === "light" ? "dark" : "light")}
      data-testid="button-theme-toggle"
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
    >
      <SunMoon className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  );
}
