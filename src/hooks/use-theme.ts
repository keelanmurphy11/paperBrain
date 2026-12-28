"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, STORAGE_KEY, THEMES, type ThemeId } from "@/lib/theme";

const listeners = new Set<() => void>();

function currentTheme(): ThemeId {
  const id = document.documentElement.dataset.theme;
  return THEMES.find((theme) => theme.id === id)?.id ?? DEFAULT_THEME;
}

export function setTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private browsing: the look lasts until the app is closed.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
}
