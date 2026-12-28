"use client";

import { useEffect } from "react";
import { useTheme } from "@/hooks/use-theme";

/** Matches the phone's status bar to the look, and to dark mode if it has one. */
export function ThemeColor() {
  const theme = useTheme();

  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    function sync() {
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
    }
    sync();
    dark.addEventListener("change", sync);
    return () => dark.removeEventListener("change", sync);
  }, [theme]);

  return null;
}
