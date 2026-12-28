"use client";

import { Check } from "lucide-react";
import { setTheme, useTheme } from "@/hooks/use-theme";
import { THEMES } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Tries a look on straight away; the choice is remembered on this device. */
export function ThemePicker() {
  const theme = useTheme();

  return (
    <div role="group" aria-label="Look">
      {THEMES.map(({ id, name, hint }) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={theme === id}
          onClick={() => setTheme(id)}
          className={cn(
            "flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors duration-fast ease-out",
            "hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
          )}
        >
          <span className="theme-swatch" data-swatch={id} aria-hidden>
            Aa
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-foreground">{name}</span>
            <span className="block text-[11px] text-muted-subtle">{hint}</span>
          </span>
          {theme === id ? (
            <Check className="size-4 shrink-0 text-accent" strokeWidth={2} aria-hidden />
          ) : null}
        </button>
      ))}
    </div>
  );
}
