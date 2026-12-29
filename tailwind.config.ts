import type { Config } from "tailwindcss";

/** Written this way so that opacity, as in `bg-accent/30`, works on our colours. */
const color = (name: string) =>
  `color-mix(in srgb, var(--color-${name}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  // Without this, a row stays in its hover colour after a tap on a phone
  future: { hoverOnlyWhenSupported: true },
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: color("background"),
        surface: color("surface"),
        foreground: color("foreground"),
        muted: {
          DEFAULT: color("muted"),
          subtle: color("muted-subtle"),
        },
        border: {
          DEFAULT: color("border"),
          subtle: color("border-subtle"),
        },
        accent: {
          DEFAULT: color("accent"),
          hover: color("accent-hover"),
          subtle: color("accent-subtle"),
        },
        hover: color("hover"),
        active: color("active"),
        danger: {
          DEFAULT: color("danger"),
          subtle: color("danger-subtle"),
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        title: [
          "var(--text-title)",
          {
            lineHeight: "var(--leading-tight)",
            fontWeight: "var(--font-weight-title)",
          },
        ],
        body: [
          "var(--text-base)",
          { lineHeight: "var(--leading-relaxed)" },
        ],
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
      },
      spacing: {
        1: "var(--space-1)",
        2: "var(--space-2)",
        3: "var(--space-3)",
        4: "var(--space-4)",
        5: "var(--space-5)",
        6: "var(--space-6)",
        8: "var(--space-8)",
        10: "var(--space-10)",
        12: "var(--space-12)",
        16: "var(--space-16)",
        sidebar: "var(--sidebar-width)",
      },
      maxWidth: {
        editor: "var(--editor-max-width)",
      },
      transitionDuration: {
        fast: "var(--duration-fast)",
        normal: "var(--duration-normal)",
      },
      transitionTimingFunction: {
        out: "var(--ease-out)",
      },
    },
  },
  plugins: [],
};
export default config;
