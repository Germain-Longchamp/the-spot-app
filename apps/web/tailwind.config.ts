import type { Config } from "tailwindcss";
import { colors } from "./lib/ui/tokens";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      // Phones with little height (320 x 568): tighter layouts.
      screens: { short: { raw: "(max-height: 640px)" } },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      colors: {
        background: colors.background,
        surface: colors.surface,
        border: colors.border,
        divider: colors.divider,
        foreground: colors.foreground,
        muted: colors.muted,
        accent: colors.accent,
        "accent-pressed": colors.accentPressed,
        "on-accent": colors.onAccent,
        "accent-soft": colors.accentSoft,
        brand: colors.brand,
        "on-brand": colors.onBrand,
        "brand-soft": colors.brandSoft,
        success: colors.success,
        danger: colors.danger,
      },
      boxShadow: {
        card: "0 1px 2px rgb(43 27 32 / 0.06), 0 4px 16px rgb(43 27 32 / 0.06)",
        lift: "0 8px 24px rgb(43 27 32 / 0.12)",
        bar: "0 -4px 16px rgb(43 27 32 / 0.08)",
      },
      keyframes: {
        "screen-in": {
          from: { opacity: "0", transform: "translateY(12px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pop-in": {
          "0%": { opacity: "0", transform: "scale(0.6)" },
          "70%": { opacity: "1", transform: "scale(1.08)" },
          "100%": { transform: "scale(1)" },
        },
        "draw-check": { to: { strokeDashoffset: "0" } },
        flash: { from: { opacity: "0.9" }, to: { opacity: "0" } },
        "soft-pulse": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.45" },
        },
        breathe: {
          "0%, 100%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.08)" },
        },
        // First opening (SCRUM-82): the logo pops in the middle, then rises.
        "intro-logo": {
          "0%": { opacity: "0", transform: "translateY(var(--intro-drop)) scale(0.7)" },
          "18%": { opacity: "1", transform: "translateY(var(--intro-drop)) scale(1.3)" },
          "28%, 55%": { opacity: "1", transform: "translateY(var(--intro-drop)) scale(1.2)" },
          "85%, 100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "intro-rise": {
          from: { opacity: "0", transform: "translateY(24px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "intro-print": {
          "0%": { opacity: "0", transform: "translateY(-18px) rotate(0)" },
          "30%": { opacity: "1" },
          "100%": { opacity: "1", transform: "translateY(34px) rotate(-6deg)" },
        },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
      },
      animation: {
        "screen-in": "screen-in 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both",
        "pop-in": "pop-in 420ms cubic-bezier(0.2, 0.8, 0.2, 1) both",
        "draw-check": "draw-check 360ms 260ms ease-out forwards",
        flash: "flash 280ms ease-out forwards",
        "soft-pulse": "soft-pulse 1.6s ease-in-out infinite",
        breathe: "breathe 1.6s ease-in-out infinite",
        "intro-logo": "intro-logo 2.4s cubic-bezier(0.2, 0.8, 0.2, 1) both",
        "intro-rise": "intro-rise 550ms cubic-bezier(0.2, 0.8, 0.2, 1) both",
        "intro-print": "intro-print 900ms cubic-bezier(0.2, 0.8, 0.2, 1) both",
        "fade-in": "fade-in 400ms ease-out both",
      },
    },
  },
  plugins: [],
};
export default config;
