import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "erupeer-theme";
const listeners = new Set<(mode: ThemeMode) => void>();

function systemTheme(): ThemeMode {
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function readStoredTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    /* ignore */
  }
  return systemTheme();
}

let currentTheme: ThemeMode = typeof document !== "undefined" ? readStoredTheme() : "light";

export function applyTheme(mode: ThemeMode) {
  currentTheme = mode;
  document.documentElement.setAttribute("data-theme", mode);
  document.documentElement.style.colorScheme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", mode === "dark" ? "#0b1220" : "#0b3d91");
  const scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute("content", mode);
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
  listeners.forEach((listener) => listener(mode));
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => currentTheme);

  useEffect(() => {
    const listener = (mode: ThemeMode) => setThemeState(mode);
    listeners.add(listener);
    setThemeState(currentTheme);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  function setTheme(mode: ThemeMode) {
    applyTheme(mode);
  }

  function toggleTheme() {
    applyTheme(currentTheme === "dark" ? "light" : "dark");
  }

  return { theme, setTheme, toggleTheme };
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className={`theme-toggle theme-toggle-dock ${className}`.trim()}
      onClick={toggleTheme}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      <span className="theme-toggle-icon" aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
      <span className="theme-toggle-label">{theme === "dark" ? "Light" : "Dark"}</span>
    </button>
  );
}

if (typeof document !== "undefined") {
  applyTheme(readStoredTheme());
}
