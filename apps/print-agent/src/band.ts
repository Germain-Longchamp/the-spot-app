import { readFileSync } from "node:fs";
import { join } from "node:path";
import opentype from "opentype.js";
import sharp from "sharp";
import {
  BAND,
  BandLineStyle,
  bandTextWidthMm,
  cleanLine,
  fitLine,
  FrameFont,
  FrameText,
  pageLayoutPx,
  PHOTO_LOGO,
  subtitleStyle,
  titleStyle,
} from "./layout";

/**
 * The texts in the band below the photo (SCRUM-60) and the icon on the photo
 * (SCRUM-84). Letters are
 * drawn as shapes from the font files shipped with the agent (opentype.js):
 * the print never depends on the fonts installed on the salon computer.
 */

let assets = join(__dirname, "..", "assets");

/**
 * Where the fonts and the icon are, for the web server that makes the pages
 * of the gallery with this same code (SCRUM-79): bundled, it has no reliable
 * __dirname. Before the first page only.
 */
export function setAssetsDir(dir: string): void {
  assets = dir;
}

/** The title's fonts other than Inter (SCRUM-72), in the weight the web app uses. */
const TITLE_FILES: Record<Exclude<FrameFont, "inter">, string> = {
  abril: "AbrilFatface-Regular.ttf",
  dancing: "DancingScript-Bold.otf",
  courier: "CourierPrime-Bold.ttf",
};

const loaded = new Map<string, opentype.Font>();
function loadFont(file: string): opentype.Font {
  let font = loaded.get(file);
  if (!font) {
    font = opentype.loadSync(join(assets, "fonts", file));
    loaded.set(file, font);
  }
  return font;
}

let icon: Buffer | null = null;
function loadIcon() {
  icon ??= readFileSync(join(assets, "icone-couleur.svg"));
  return icon;
}

function fontOf(style: BandLineStyle): opentype.Font {
  if (style.font && style.font !== "inter") return loadFont(TITLE_FILES[style.font]);
  return loadFont(style.bold ? "Inter-Bold.ttf" : "Inter-Regular.ttf");
}

/**
 * From the top of a line to its baseline, in em, as a browser places it: the
 * font's own height centred in the line (BAND.lineHeight). Inter's is
 * BAND.ascender; the other fonts are taller or shorter.
 */
export function baselineEm(style: BandLineStyle): number {
  const font = fontOf(style);
  const ascender = font.ascender / font.unitsPerEm;
  const descender = -font.descender / font.unitsPerEm;
  return (BAND.lineHeight - (ascender + descender)) / 2 + ascender;
}

/** The characters of a text the line's font cannot draw (none expected). */
export function missingChars(text: string, style: BandLineStyle): string[] {
  const font = fontOf(style);
  return Array.from(new Set(Array.from(text))).filter((c) => !/\s/.test(c) && font.charToGlyph(c).index === 0);
}

/** Width of a text at a size of 1, letter spacing included. */
export function measureEm(text: string, style: BandLineStyle): number {
  return fontOf(style).getAdvanceWidth(text, 1, {
    kerning: true,
    letterSpacing: style.letterSpacingEm,
  });
}

/** Hex digits only: the colours are ours, but they go into SVG markup. */
const hex = (value: string) => value.replace(/[^0-9A-Fa-f]/g, "");

interface Laid {
  text: string;
  sizeMm: number;
  style: BandLineStyle;
}

/** The lines as they will be printed, fitted to the room. */
export function layBand(frame: FrameText): Laid[] {
  const maxWidth = bandTextWidthMm();
  return [
    { raw: frame.line1, style: titleStyle(frame.font, frame.textColor) },
    { raw: frame.line2, style: subtitleStyle(frame.textColor) },
  ]
    .map(({ raw, style }) => {
      const text = cleanLine(raw, style);
      return { ...fitLine(text, style, maxWidth, (t) => measureEm(t, style)), style };
    })
    .filter((line) => line.text.length > 0);
}

/**
 * The layers to set on the page: the icon on the photo and the text of the
 * band (one SVG of shapes), placed in pixels at the page's resolution.
 */
export async function bandLayers(frame: FrameText, dpi: number): Promise<sharp.OverlayOptions[]> {
  const { page, photo } = pageLayoutPx(dpi);
  const px = (mm: number) => (mm / 25.4) * dpi;
  const bandTop = photo.top + photo.height;
  const bandHeight = page.height - bandTop;

  // The icon on the photo, top right (SCRUM-84).
  const layers: sharp.OverlayOptions[] = [];
  const iconSize = Math.round(px(PHOTO_LOGO.sizeMm));
  const inset = Math.round(px(PHOTO_LOGO.insetMm));
  layers.push({
    input: await sharp(loadIcon(), { density: 300 }).resize(iconSize, iconSize).png().toBuffer(),
    left: photo.left + photo.width - inset - iconSize,
    top: photo.top + inset,
  });

  const lines = layBand(frame);
  if (lines.length === 0) return layers;

  const heights = lines.map((line) => px(line.sizeMm) * BAND.lineHeight);
  const block = heights.reduce((a, b) => a + b, 0) + px(BAND.lineGapMm) * (lines.length - 1);
  let top = bandTop + (bandHeight - block) / 2;

  const paths = lines.map((line, i) => {
    const size = px(line.sizeMm);
    const baseline = top + size * baselineEm(line.style);
    top += heights[i] + px(BAND.lineGapMm);
    const d = fontOf(line.style)
      .getPath(line.text, 0, baseline, size, { kerning: true, letterSpacing: line.style.letterSpacingEm })
      .toPathData(2);
    return `<path d="${d}" fill="#${hex(line.style.color)}"/>`;
  });

  // Only the band: drawn at the photo's left edge.
  const width = Math.ceil(px(bandTextWidthMm())) + 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${page.height}"><g>${paths.join("")}</g></svg>`;
  layers.push({ input: Buffer.from(svg), left: photo.left, top: 0 });
  return layers;
}
