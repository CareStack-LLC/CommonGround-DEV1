"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Sun, Moon, Monitor } from "lucide-react";
import { DARK_MODE_ENABLED } from '@/lib/theme';

type ThemePreference = "light" | "dark" | "system";

function applyTheme(pref: ThemePreference) {
  const root = document.documentElement;
  if (!DARK_MODE_ENABLED) {
    root.classList.remove("dark");
    return;
  }
  if (pref === "dark") {
    root.classList.add("dark");
  } else if (pref === "light") {
    root.classList.remove("dark");
  } else {
    // System preference
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (systemDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }
}

const THEME_KEY = "cg_theme_preference";
const THEME_EVENT = "cg-theme-change";

function subscribeTheme(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(THEME_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}

function readTheme(): ThemePreference {
  return (localStorage.getItem(THEME_KEY) as ThemePreference | null) ?? "system";
}

export function ThemeToggle() {
  const preference = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as ThemePreference);

  useEffect(() => {
    applyTheme(preference);
  }, [preference]);

  function setTheme(pref: ThemePreference) {
    localStorage.setItem(THEME_KEY, pref);
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  const options: { value: ThemePreference; icon: typeof Sun; label: string }[] = [
    { value: "light", icon: Sun, label: "Light" },
    { value: "dark", icon: Moon, label: "Dark" },
    { value: "system", icon: Monitor, label: "System" },
  ];

  // Dark mode is disabled for now (lib/theme.ts); hide the switch.
  if (!DARK_MODE_ENABLED) return null;

  return (
    <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
      {options.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          onClick={() => setTheme(value)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
            preference === value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
          title={label}
        >
          <Icon className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
