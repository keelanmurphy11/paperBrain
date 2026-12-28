"use client";

import { useEffect } from "react";
import { useLook } from "@/hooks/use-theme";

/** Matches the phone's status bar to the look. */
export function ThemeColor() {
  const look = useLook();

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
  }, [look]);

  return null;
}
