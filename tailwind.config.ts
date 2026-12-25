import type { Config } from "tailwindcss";

/**
 * An accent and its scale, from the palette (client/src/styles/athena.css). A
 * colour named here replaces Tailwind's own of that name whole, so one named as
 * a single value leaves `amber-400` and every other step with no rule, and an
 * element that asks for it in the colour it inherits.
 */
const accentScale = (name: string) => ({
  DEFAULT: `hsl(var(--accent-${name}) / <alpha-value>)`,
  ...Object.fromEntries(
    [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((step) => [step, `hsl(var(--${name}-${step}) / <alpha-value>)`]),
  ),
});

/**
 * A Tailwind hue's two text steps, from the palette: its own on the dark ground,
 * the deep ones on paper, where `emerald-400` would read at 1.5 to 1.
 */
const textSteps = (hue: string) => ({
  300: `hsl(var(--text-${hue}-300) / <alpha-value>)`,
  400: `hsl(var(--text-${hue}-400) / <alpha-value>)`,
});

export default {
  darkMode: ["class"],
  content: ["./client/index.html", "./client/src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      borderRadius: {
        lg: ".5625rem", /* 9px */
        md: ".375rem", /* 6px */
        sm: ".1875rem", /* 3px */
      },
      colors: {
        // Flat / base colors (regular buttons)
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
          border: "hsl(var(--card-border) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
          border: "hsl(var(--popover-border) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
          border: "var(--primary-border)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
          border: "var(--secondary-border)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
          border: "var(--muted-border)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
          border: "var(--accent-border)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
          border: "var(--destructive-border)",
        },
        ring: "hsl(var(--ring) / <alpha-value>)",
        chart: {
          "1": "hsl(var(--chart-1) / <alpha-value>)",
          "2": "hsl(var(--chart-2) / <alpha-value>)",
          "3": "hsl(var(--chart-3) / <alpha-value>)",
          "4": "hsl(var(--chart-4) / <alpha-value>)",
          "5": "hsl(var(--chart-5) / <alpha-value>)",
        },
        sidebar: {
          ring: "hsl(var(--sidebar-ring) / <alpha-value>)",
          DEFAULT: "hsl(var(--sidebar) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-foreground) / <alpha-value>)",
          border: "hsl(var(--sidebar-border) / <alpha-value>)",
        },
        "sidebar-primary": {
          DEFAULT: "hsl(var(--sidebar-primary) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-primary-foreground) / <alpha-value>)",
          border: "var(--sidebar-primary-border)",
        },
        "sidebar-accent": {
          DEFAULT: "hsl(var(--sidebar-accent) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-accent-foreground) / <alpha-value>)",
          border: "var(--sidebar-accent-border)"
        },
        status: {
          online: "rgb(34 197 94)",
          away: "rgb(245 158 11)",
          busy: "rgb(239 68 68)",
          offline: "rgb(156 163 175)",
        },
        cyan: {
          DEFAULT: "hsl(var(--cyan) / <alpha-value>)",
          foreground: "hsl(var(--cyan-foreground) / <alpha-value>)",
        },
        magenta: {
          DEFAULT: "hsl(var(--magenta) / <alpha-value>)",
          foreground: "hsl(var(--magenta-foreground) / <alpha-value>)",
        },
        // Mythos surfaces: three raised greys above the ground, for panels,
        // inputs and chips.
        "surface-0": "hsl(var(--surface-0) / <alpha-value>)",
        "surface-1": "hsl(var(--surface-1) / <alpha-value>)",
        "surface-2": "hsl(var(--surface-2) / <alpha-value>)",
        // Gold: the primary metal and its unlit rule.
        gold: {
          DEFAULT: "hsl(var(--gold) / <alpha-value>)",
          dim: "hsl(var(--gold-dim) / <alpha-value>)",
        },
        // The two secondary accents named in the palette.
        violet: accentScale("violet"),
        amber: accentScale("amber"),
        // Severity. Reserved -- these classes should only ever colour severity.
        sev: {
          critical: "hsl(var(--sev-critical) / <alpha-value>)",
          high: "hsl(var(--sev-high) / <alpha-value>)",
          medium: "hsl(var(--sev-medium) / <alpha-value>)",
          low: "hsl(var(--sev-low) / <alpha-value>)",
          info: "hsl(var(--sev-info) / <alpha-value>)",
        },
      },
      // Text alone: a fill, a tint or a border of the same name keeps the colour above.
      textColor: {
        primary: { DEFAULT: "hsl(var(--text-primary) / <alpha-value>)" },
        destructive: { DEFAULT: "hsl(var(--text-destructive) / <alpha-value>)" },
        sev: {
          critical: "hsl(var(--text-sev-critical) / <alpha-value>)",
          info: "hsl(var(--text-sev-info) / <alpha-value>)",
        },
        emerald: textSteps("emerald"),
        sky: textSteps("sky"),
        orange: textSteps("orange"),
        teal: textSteps("teal"),
        fuchsia: textSteps("fuchsia"),
        indigo: textSteps("indigo"),
        rose: textSteps("rose"),
        slate: textSteps("slate"),
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        serif: ["var(--font-serif)"],
        mono: ["var(--font-mono)"],
      },
      keyframes: {
        "pulse-glow": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
        "scan-line": {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(100%)" },
        },
        "shimmer": {
          "0%": { backgroundPosition: "-1000px 0" },
          "100%": { backgroundPosition: "1000px 0" },
        },
        "count-up": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
        "scan-line": "scan-line 3s linear infinite",
        "shimmer": "shimmer 2s linear infinite",
        "count-up": "count-up 0.5s ease-out",
      },
      backdropBlur: {
        xs: "2px",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
