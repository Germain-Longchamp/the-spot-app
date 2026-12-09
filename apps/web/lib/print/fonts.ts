import type { FrameFont } from "@/lib/print/layout";

/**
 * The CSS font stack of each title font (SCRUM-72), from the variables set in
 * app/layout.tsx. Inter: the page's own.
 */
export const FRAME_FONT_FAMILY: Record<FrameFont, string> = {
  inter: "var(--font-inter), system-ui, sans-serif",
  abril: "var(--font-abril), Georgia, serif",
  dancing: "var(--font-dancing), cursive",
  courier: "var(--font-courier), 'Courier New', monospace",
};
