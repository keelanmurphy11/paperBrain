"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_LOOK,
  findLook,
  lookAttributes,
  STORAGE_KEY,
  type LookId,
} from "@/lib/theme";

const listeners = new Set<() => void>();

function currentLook(): LookId {
  const { theme, palette } = document.documentElement.dataset;
  return findLook(palette ?? theme).id;
}

export function setLook(id: LookId) {
  for (const [name, value] of Object.entries(lookAttributes(findLook(id)))) {
    if (value) document.documentElement.setAttribute(name, value);
    else document.documentElement.removeAttribute(name);
  }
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

export function useLook(): LookId {
  return useSyncExternalStore(subscribe, currentLook, () => DEFAULT_LOOK.id);
}
