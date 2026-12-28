/** Looks for the app. Each one is styled in src/app/themes.css. */
export const THEMES = [
  { id: "classic", name: "Classic", hint: "The original look" },
  { id: "paper", name: "Paper", hint: "Warm and bookish" },
  { id: "focus", name: "Focus", hint: "Crisp and compact" },
  { id: "cards", name: "Cards", hint: "Soft and colourful" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "classic";
export const STORAGE_KEY = "paperbrain-theme";

/** Runs in <head>, so the chosen look is there from the first paint. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${STORAGE_KEY}");if(${JSON.stringify(
  THEMES.map((theme) => theme.id)
)}.includes(t))document.documentElement.dataset.theme=t}catch(e){}`;
