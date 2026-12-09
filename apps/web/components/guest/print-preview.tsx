"use client";

import { useEffect, useState } from "react";
import { PencilIcon } from "@/components/ui/icons";
import { FRAME_FONT_FAMILY } from "@/lib/print/fonts";
import {
  BAND,
  BandLineStyle,
  bandTextWidthMm,
  cleanLine,
  fitLine,
  CropZone,
  frameFontOf,
  FrameText,
  pageLayoutPercent,
  PRINT_LAYOUT,
  titleStyle,
} from "@/lib/print/layout";

const layout = pageLayoutPercent();

/** A length on the paper, as a share of the page's width (it is a container). */
const cqw = (mm: number) => `${(mm / PRINT_LAYOUT.paperMm.width) * 100}cqw`;

interface Line {
  text: string;
  sizeMm: number;
  style: BandLineStyle;
  /** The CSS font stack the line is drawn with. */
  family: string;
}

/** Share of the band's width a fitted line may take on screen. */
const SAFETY = 0.95;

/** Line 1 in the print's font (SCRUM-72), line 2 always in Inter capitals. */
function lineSpecs(frame: FrameText | null | undefined) {
  const font = frameFontOf(frame?.font);
  return [
    { raw: frame?.line1 ?? "", style: titleStyle(font), family: FRAME_FONT_FAMILY[font] },
    { raw: frame?.line2 ?? "", style: BAND.line2 as BandLineStyle, family: FRAME_FONT_FAMILY.inter },
  ];
}

/**
 * The band's lines fitted as the agent fits them (SCRUM-60), measured with
 * the page's own fonts once they have loaded. Until then: the mockup's sizes,
 * and the browser cuts a line that is too long.
 */
function useBandLines(frame: FrameText | null | undefined): Line[] {
  const line1 = frame?.line1 ?? "";
  const line2 = frame?.line2 ?? "";
  const font = frameFontOf(frame?.font);
  const [lines, setLines] = useState<Line[]>(() =>
    lineSpecs(frame).map(({ raw, style, family }) => ({
      text: cleanLine(raw, style),
      sizeMm: style.sizeMm,
      style,
      family,
    }))
  );

  useEffect(() => {
    let active = true;
    const specs = lineSpecs({ line1, line2, font });
    // A hidden line, styled as the real one: the browser measures the text
    // exactly as it will draw it (a canvas may not apply the same font).
    const probe = document.createElement("span");
    Object.assign(probe.style, {
      position: "absolute",
      visibility: "hidden",
      whiteSpace: "nowrap",
      fontSize: "100px",
    });
    document.body.appendChild(probe);
    // The stacks with their variables resolved, for document.fonts.load.
    const resolved = specs.map(({ family }) => {
      probe.style.fontFamily = family;
      return getComputedStyle(probe).fontFamily;
    });
    // Out of the page until the fonts are there: it must not widen it.
    probe.remove();

    const fit = () => {
      if (!active) return;
      document.body.appendChild(probe);
      setLines(
        specs.map(({ raw, style, family }, i) => {
          const text = cleanLine(raw, style);
          probe.style.fontFamily = resolved[i];
          probe.style.fontWeight = style.bold ? "700" : "400";
          probe.style.letterSpacing = `${style.letterSpacingEm}em`;
          const measureEm = (t: string) => {
            probe.textContent = t;
            return probe.getBoundingClientRect().width / 100;
          };
          // A little margin: drawn small, some systems widen letters a bit
          // (hinting), and the line would end cut by the browser.
          return { ...fitLine(text, style, bandTextWidthMm() * SAFETY, measureEm), style, family };
        })
      );
      probe.remove();
    };
    // Measured with the real fonts: wait until they have loaded (they load
    // lazily, and a fallback font would give other widths).
    if (document.fonts?.load) {
      Promise.all(
        specs.map(({ style }, i) => document.fonts.load(`${style.bold ? 700 : 400} 16px ${resolved[i]}`))
      ).then(fit, fit);
    } else fit();
    return () => {
      active = false;
      probe.remove();
    };
  }, [line1, line2, font]);

  return lines.filter((line) => line.text.length > 0);
}

/** The texts and the icon below the photo, placed as on the print. */
function Band({ frame }: { frame: FrameText }) {
  const lines = useBandLines(frame);
  const bandTop = layout.photo.top + layout.photo.height;
  return (
    <div
      data-testid="print-band"
      className="absolute flex items-center justify-between text-left"
      style={{
        left: `${layout.photo.left}%`,
        width: `${layout.photo.width}%`,
        top: `${bandTop}%`,
        bottom: 0,
      }}
    >
      <div
        className="flex min-w-0 flex-col"
        style={{ width: cqw(bandTextWidthMm()), gap: cqw(BAND.lineGapMm) }}
      >
        {lines.map((line, i) => (
          <span
            key={i}
            data-testid={`print-line${i + 1}`}
            data-font={line.style.font}
            className="overflow-hidden text-ellipsis whitespace-nowrap"
            style={{
              fontFamily: line.family,
              fontSize: cqw(line.sizeMm),
              lineHeight: BAND.lineHeight,
              fontWeight: line.style.bold ? 700 : 400,
              letterSpacing: `${line.style.letterSpacingEm}em`,
              color: line.style.color,
            }}
          >
            {line.text}
          </span>
        ))}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/icone-couleur.svg"
        alt=""
        data-testid="print-icon"
        className="shrink-0"
        style={{ width: cqw(BAND.iconMm), height: cqw(BAND.iconMm) }}
      />
    </div>
  );
}

/** The whole photo, scaled and moved so the zone fills the frame exactly. */
function cropStyle(zone: CropZone) {
  return {
    width: `${100 / zone.w}%`,
    height: `${100 / zone.h}%`,
    left: `${(-zone.x / zone.w) * 100}%`,
    top: `${(-zone.y / zone.h) * 100}%`,
  };
}

/**
 * The print as it will come out (SCRUM-65): white paper in portrait, the
 * Polaroid borders, the photo cut to 4:5 in the middle (object-cover keeps
 * the centre, the same zone as `centerCrop`) and the empty band below.
 * Every number comes from lib/print/layout.ts, shared with the print agent.
 *
 * `fit`: takes the room it is given (a container with a size) and shrinks to
 * it. Otherwise as wide as `maxWidth`, never taller than half the screen.
 *
 * `onOpen`: the page becomes a button that shows it full screen (SCRUM-66).
 * `frame`: the texts of the band below the photo (SCRUM-60).
 * `onEditText`: a pencil on the photo, just above the band, and the band
 * itself, open the texts (SCRUM-75). Screen only: never on the print, off by
 * default (thumbnails, admin, full screen).
 */
export function PrintPreview({
  src,
  fit = false,
  maxWidth = "24rem",
  onOpen,
  openLabel = "Voir le tirage en grand",
  frame,
  crop,
  onEditText,
}: {
  /** null: the photo could not be loaded; the page and its band stay. */
  src: string | null;
  fit?: boolean;
  maxWidth?: string;
  onOpen?: () => void;
  openLabel?: string;
  frame?: FrameText | null;
  /** The stored zone (SCRUM-69); without one, the middle of the photo. */
  crop?: CropZone | null;
  onEditText?: () => void;
}) {
  const ratio = layout.pageRatio;
  const width = fit
    ? `min(100cqw, calc(100cqh * ${ratio}))`
    : `min(100%, ${maxWidth}, calc(52dvh * ${ratio}))`;

  const sheet = (
    <div
      data-testid="print-page"
      className="relative mx-auto shrink-0 rounded-sm bg-surface shadow-lift [container-type:inline-size]"
      style={{ width, aspectRatio: `${ratio}` }}
    >
      <div
        className="absolute overflow-hidden bg-divider"
        style={{
          left: `${layout.photo.left}%`,
          top: `${layout.photo.top}%`,
          width: `${layout.photo.width}%`,
          height: `${layout.photo.height}%`,
        }}
      >
        {src === null ? (
          <span role="img" aria-label="Photo indisponible" className="block size-full" />
        ) : (
          // A local blob or a short-lived signed link: nothing for an image
          // optimizer to do.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt="Votre photo"
            data-testid="print-photo"
            className={crop ? "absolute max-w-none" : "size-full object-cover"}
            style={crop ? cropStyle(crop) : undefined}
          />
        )}
      </div>
      {frame && <Band frame={frame} />}
      {onEditText && (
        <>
          {/* Opening it full screen: the photo, not the band, when both are there. */}
          {onOpen && (
            <button
              type="button"
              onClick={onOpen}
              aria-label={openLabel}
              className="absolute"
              style={{
                left: `${layout.photo.left}%`,
                top: `${layout.photo.top}%`,
                width: `${layout.photo.width}%`,
                height: `${layout.photo.height}%`,
              }}
            />
          )}
          {/* The whole band is a target too; the pencil is the named control. */}
          <div
            aria-hidden="true"
            data-testid="print-band-edit"
            onClick={onEditText}
            className="absolute inset-x-0 bottom-0 cursor-pointer"
            style={{ top: `${layout.photo.top + layout.photo.height}%` }}
          />
          <button
            type="button"
            data-testid="frame-text-edit"
            onClick={onEditText}
            aria-label="Modifier le texte du tirage"
            className="absolute flex size-10 items-center justify-center rounded-full bg-surface text-accent shadow-lift ring-1 ring-black/5 transition-transform active:scale-90"
            style={{
              right: `calc(${100 - layout.photo.left - layout.photo.width}% + 8px)`,
              bottom: `calc(${100 - layout.photo.top - layout.photo.height}% + 8px)`,
            }}
          >
            <PencilIcon size={18} />
          </button>
        </>
      )}
    </div>
  );

  const page = onOpen && !onEditText ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={openLabel}
      // A button shrinks to its content: without `fit`, it takes the width
      // the page is sized against (SCRUM-69).
      className={`flex max-h-full max-w-full justify-center rounded-sm transition-transform active:scale-[0.98] ${
        fit ? "" : "w-full"
      }`}
    >
      {sheet}
    </button>
  ) : (
    sheet
  );

  if (!fit) return page;
  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size]">
      {page}
    </div>
  );
}
