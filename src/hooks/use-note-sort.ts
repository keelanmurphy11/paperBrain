"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { NoteSortMode } from "@/lib/notes";

const STORAGE_KEY = "paperbrain.note-sort";

const listeners = new Set<() => void>();
/** Used when this device doesn't let the app remember it. */
let unsaved: NoteSortMode | null = null;

function isSortMode(value: unknown): value is NoteSortMode {
  return value === "manual" || value === "updated" || value === "created" || value === "title";
}

function readMode(): NoteSortMode | null {
  if (unsaved) return unsaved;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isSortMode(stored) ? stored : null;
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Read while rendering, so a list never shows in one order and then jumps. */
export function useNoteSort(
  defaultMode: NoteSortMode
): [NoteSortMode, (mode: NoteSortMode) => void] {
  const mode = useSyncExternalStore(subscribe, readMode, () => null);

  const setMode = useCallback((next: NoteSortMode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      unsaved = null;
    } catch {
      unsaved = next;
    }
    for (const listener of listeners) listener();
  }, []);

  return [mode ?? defaultMode, setMode];
}
