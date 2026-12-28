/**
 * Looks for the app, styled in src/app/themes.css. A look is a style, and for
 * the dark ones also a palette that replaces the style's light colours.
 */
export const LIGHT_LOOKS = [
  { id: "paper", name: "Paper", hint: "Warm, bookish", style: "paper" },
  { id: "focus", name: "Focus", hint: "Crisp, compact", style: "focus" },
  { id: "cards", name: "Cards", hint: "Soft, colourful", style: "cards" },
  { id: "classic", name: "Classic", hint: "The original", style: "classic" },
] as const;

export const DARK_LOOKS = [
  { id: "ink", name: "Ink", hint: "Paper, in charcoal", style: "paper" },
  { id: "graphite", name: "Graphite", hint: "Focus, in black", style: "focus" },
  { id: "midnight", name: "Midnight", hint: "Cards, in navy", style: "cards" },
  { id: "forest", name: "Forest", hint: "Paper, in green", style: "paper" },
] as const;

export type Look = (typeof LIGHT_LOOKS)[number] | (typeof DARK_LOOKS)[number];
export type LookId = Look["id"];

const LOOKS: readonly Look[] = [...LIGHT_LOOKS, ...DARK_LOOKS];

export const DEFAULT_LOOK = LIGHT_LOOKS[0];
export const STORAGE_KEY = "paperbrain-theme";

/** The attributes that themes.css styles. */
export function lookAttributes(look: Look) {
  const dark = DARK_LOOKS.some(({ id }) => id === look.id);
  return {
    "data-theme": look.style,
    "data-palette": dark ? look.id : undefined,
  };
}

export function findLook(id: string | null | undefined): Look {
  return LOOKS.find((look) => look.id === id) ?? DEFAULT_LOOK;
}

/** Runs in <head>, so the chosen look is there from the first paint. */
export const THEME_BOOT_SCRIPT = `try{var a=${JSON.stringify(
  Object.fromEntries(LOOKS.map((look) => [look.id, lookAttributes(look)]))
)}[localStorage.getItem("${STORAGE_KEY}")];for(var k in a)document.documentElement.setAttribute(k,a[k])}catch(e){}`;
