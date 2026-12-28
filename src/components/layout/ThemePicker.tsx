"use client";

import { setLook, useLook } from "@/hooks/use-theme";
import { DARK_LOOKS, LIGHT_LOOKS, lookAttributes } from "@/lib/theme";
import { cn } from "@/lib/utils";

const COLUMNS = [
  { title: "Light", looks: LIGHT_LOOKS },
  { title: "Dark", looks: DARK_LOOKS },
];

/** Tries a look on straight away; the choice is remembered on this device. */
export function ThemePicker() {
  const current = useLook();

  return (
    <div className="grid grid-cols-2 gap-1 px-1.5">
      {COLUMNS.map(({ title, looks }) => (
        <div key={title} role="group" aria-label={`${title} looks`}>
          <p className="px-1.5 py-1 text-xs text-muted">{title}</p>
          {looks.map((look) => (
            <button
              key={look.id}
              type="button"
              role="menuitemradio"
              aria-checked={current === look.id}
              onClick={() => setLook(look.id)}
              className={cn(
                "flex min-h-11 w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm transition-colors duration-fast ease-out",
                "hover:bg-hover focus-visible:bg-hover focus-visible:outline-none",
                current === look.id && "bg-active ring-1 ring-inset ring-accent"
              )}
            >
              <span className="theme-swatch" {...lookAttributes(look)} aria-hidden>
                Aa
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-foreground">{look.name}</span>
                <span className="block text-[11px] leading-tight text-muted-subtle">
                  {look.hint}
                </span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
