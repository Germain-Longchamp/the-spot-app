"use client";

import { useEffect, useRef, useState } from "react";
import { PencilIcon } from "@/components/ui/icons";
import { FRAME_FONT_FAMILY } from "@/lib/print/fonts";
import {
  BAND,
  BandLineStyle,
  bandTextWidthMm,
  cleanLine,
  fitLine,
  CropZone,
  FRAME_BACKGROUNDS,
  FRAME_TEXT_COLORS,
  frameBackgroundOf,
  frameFontOf,
  FrameText,
  frameTextColorOf,
  pageLayoutPercent,
  PHOTO_LOGO,
  PRINT_LAYOUT,
  titleStyle,
} from "@/lib/print/layout";

const layout = pageLayoutPercent();

/** From the paper's right edge to the icon's (SCRUM-84). */
const PHOTO_LOGO_RIGHT_MM =
  (PRINT_LAYOUT.paperMm.width - PRINT_LAYOUT.photoMm.width) / 2 +
  PHOTO_LOGO.insetMm;

/** A length on the paper, as a share of the page's width (it is a container). */
const cqw = (mm: number) => `${(mm / PRINT_LAYOUT.paperMm.width) * 100}cqw`;

interface Line {
  text: string;
  sizeMm: number;
  style: BandLineStyle;
  /** The CSS font stack the line is drawn with. */
  family: string;
  /** Its drawn width once measured with the real fonts (SCRUM-83). */
  widthMm?: number;
}

/** Share of the band's width a fitted line may take on screen. */
const SAFETY = 0.95;

/** Line 1 in the print's font (SCRUM-72), line 2 always in Inter capitals. */
function lineSpecs(frame: FrameText | null | undefined) {
  const font = frameFontOf(frame?.font);
  return [
    {
      raw: frame?.line1 ?? "",
      style: titleStyle(font),
      family: FRAME_FONT_FAMILY[font],
    },
    {
      raw: frame?.line2 ?? "",
      style: BAND.line2 as BandLineStyle,
      family: FRAME_FONT_FAMILY.inter,
    },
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
    })),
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
          const fitted = fitLine(
            text,
            style,
            bandTextWidthMm() * SAFETY,
            measureEm,
          );
          const widthMm = fitted.text
            ? measureEm(fitted.text) * fitted.sizeMm
            : 0;
          return { ...fitted, style, family, widthMm };
        }),
      );
      probe.remove();
    };
    // Measured with the real fonts: wait until they have loaded (they load
    // lazily, and a fallback font would give other widths).
    if (document.fonts?.load) {
      Promise.all(
        specs.map(({ style }, i) =>
          document.fonts.load(`${style.bold ? 700 : 400} 16px ${resolved[i]}`),
        ),
      ).then(fit, fit);
    } else fit();
    return () => {
      active = false;
      probe.remove();
    };
  }, [line1, line2, font]);

  return lines;
}

/** The pencil's room after the title (SCRUM-83), in CSS pixels. */
const PEN_PX = 28;
/** Its touch target around the drawn circle. */
const PEN_TOUCH_PX = 44;
const PEN_PAD_PX = (PEN_TOUCH_PX - PEN_PX) / 2;
const PEN_GAP_MM = 1.6;
/** On a small preview, 1.6 mm is a few pixels: never closer than this. */
const PEN_MIN_GAP_PX = 8;
/** The pencil stays within the band's width (the icon left it, SCRUM-84). */
const PEN_LIMIT_MM = PRINT_LAYOUT.photoMm.width;

/** The band's width in pixels, followed as the page is resized. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.getBoundingClientRect().width);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The pencil's name; « Personnaliser le tirage » once it opens the ambiances too (SCRUM-89). */
const EDIT_LABEL = "Modifier le texte du tirage";

function Pen({
  onClick,
  style,
  label = EDIT_LABEL,
}: {
  onClick: () => void;
  style: React.CSSProperties;
  label?: string;
}) {
  return (
    <button
      type="button"
      data-testid="frame-text-edit"
      onClick={onClick}
      aria-label={label}
      // 28 px drawn, 44 px to touch.
      className="group absolute z-10 flex items-center justify-center"
      style={{ width: PEN_TOUCH_PX, height: PEN_TOUCH_PX, ...style }}
    >
      <span
        data-testid="frame-text-edit-circle"
        className="flex items-center justify-center rounded-full bg-surface text-accent shadow-lift ring-1 ring-black/5 transition-transform group-active:scale-90"
        style={{ width: PEN_PX, height: PEN_PX }}
      >
        <PencilIcon size={16} />
      </span>
    </button>
  );
}

/**
 * The texts below the photo, placed as on the print.
 * `hint`: shown in place of an empty line 2, screen only (SCRUM-83).
 * `onEditText`: the pencil, right after the title when there is room, else
 * just above the band on the right.
 */
function Band({
  frame,
  hint,
  onEditText,
  editLabel,
}: {
  frame: FrameText;
  hint?: string;
  onEditText?: () => void;
  editLabel?: string;
}) {
  const all = useBandLines(frame);
  const [ref, widthPx] = useWidth();
  const lines = all.filter((line) => line.text.length > 0);
  // The event's colour (SCRUM-85): raspberry and grey by default.
  const colors = FRAME_TEXT_COLORS[frameTextColorOf(frame.textColor)];
  const showHint = Boolean(hint) && !all[1]?.text;
  const bandTop = layout.photo.top + layout.photo.height;

  const title = all[0];
  const pxPerMm = widthPx / PRINT_LAYOUT.photoMm.width;
  const titleMm = title?.widthMm ?? 0;
  const gapPx = Math.max(PEN_GAP_MM * pxPerMm, PEN_MIN_GAP_PX);
  const afterTitle =
    Boolean(onEditText) &&
    Boolean(title?.text) &&
    title?.widthMm !== undefined &&
    pxPerMm > 0 &&
    titleMm * pxPerMm + gapPx + PEN_PX <= PEN_LIMIT_MM * pxPerMm;

  return (
    <div
      ref={ref}
      data-testid="print-band"
      className="absolute flex items-center text-left"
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
        {lines.map((line, i) => {
          const text = (
            <span
              key={i}
              data-testid={`print-line${all.indexOf(line) + 1}`}
              data-font={line.style.font}
              className="overflow-hidden text-ellipsis whitespace-nowrap"
              style={{
                fontFamily: line.family,
                fontSize: cqw(line.sizeMm),
                lineHeight: BAND.lineHeight,
                fontWeight: line.style.bold ? 700 : 400,
                letterSpacing: `${line.style.letterSpacingEm}em`,
                color: all.indexOf(line) === 0 ? colors.line1 : colors.line2,
              }}
            >
              {line.text}
            </span>
          );
          if (!(i === 0 && afterTitle)) return text;
          // The line cuts what overflows it: the pencil sits beside it.
          return (
            <div key={i} className="relative">
              {text}
              <Pen
                label={editLabel}
                onClick={onEditText!}
                style={{
                  left: `calc(${cqw(titleMm)} + max(${cqw(PEN_GAP_MM)}, ${PEN_MIN_GAP_PX}px) - ${PEN_PAD_PX}px)`,
                  top: "50%",
                  transform: "translateY(-50%)",
                }}
              />
            </div>
          );
        })}
        {showHint && (
          <span
            aria-hidden="true"
            data-testid="print-line2-hint"
            className="overflow-hidden text-ellipsis whitespace-nowrap"
            style={{
              fontFamily: FRAME_FONT_FAMILY.inter,
              fontSize: cqw(BAND.line2.sizeMm),
              lineHeight: BAND.lineHeight,
              letterSpacing: `${BAND.line2.letterSpacingEm}em`,
              color: "#A8999C",
            }}
          >
            {hint!.toUpperCase()}
          </span>
        )}
      </div>
      {onEditText && !afterTitle && (
        <Pen
          label={editLabel}
          onClick={onEditText}
          style={{ right: 8 - PEN_PAD_PX, bottom: `calc(100% + ${8 - PEN_PAD_PX}px)` }}
        />
      )}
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
 * `onEditText`: a pencil right after the title (SCRUM-83; just above the
 * band when there is no room), and the band itself, open the texts (SCRUM-75). Screen only: never on the print, off by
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
  editLabel,
  subtitleHint,
  backgroundSrc,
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
  /** The pencil's name for screen readers. */
  editLabel?: string;
  /** Shown in place of an empty line 2, on screen only (SCRUM-83). */
  subtitleHint?: string;
  /** The event's background image (SCRUM-85), when the frame asks for one. */
  backgroundSrc?: string | null;
}) {
  const background = frameBackgroundOf(frame?.background);
  const backgroundImage = frame && background === "image" ? backgroundSrc ?? null : null;
  const ratio = layout.pageRatio;
  const width = fit
    ? `min(100cqw, calc(100cqh * ${ratio}))`
    : `min(100%, ${maxWidth}, calc(52dvh * ${ratio}))`;

  const sheet = (
    <div
      data-testid="print-page"
      data-background={frame ? background : undefined}
      className="relative mx-auto shrink-0 overflow-hidden rounded-sm shadow-lift [container-type:inline-size]"
      style={{
        width,
        aspectRatio: `${ratio}`,
        backgroundColor: frame ? FRAME_BACKGROUNDS[background].color : "#FFFFFF",
      }}
    >
      {backgroundImage && (
        // A short-lived signed link: nothing for an image optimizer to do.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={backgroundImage}
          alt=""
          data-testid="print-background"
          className="pointer-events-none absolute inset-0 size-full object-cover"
        />
      )}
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
          <span
            role="img"
            aria-label="Photo indisponible"
            className="block size-full"
          />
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
      {frame && (
        <>
          {/* The icon on the photo, top right, as on the print (SCRUM-84). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/icone-couleur.svg"
            alt=""
            data-testid="print-icon"
            className="pointer-events-none absolute"
            style={{
              right: cqw(PHOTO_LOGO_RIGHT_MM),
              top: cqw(PRINT_LAYOUT.topBorderMm + PHOTO_LOGO.insetMm),
              width: cqw(PHOTO_LOGO.sizeMm),
              height: cqw(PHOTO_LOGO.sizeMm),
            }}
          />
          <Band frame={frame} hint={subtitleHint} onEditText={onEditText} editLabel={editLabel} />
        </>
      )}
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
          {/* Without texts, the pencil stays on the photo, just above the band. */}
          {!frame && (
            <Pen
              label={editLabel}
              onClick={onEditText}
              style={{
                right: `calc(${100 - layout.photo.left - layout.photo.width}% + ${8 - PEN_PAD_PX}px)`,
                bottom: `calc(${100 - layout.photo.top - layout.photo.height}% + ${8 - PEN_PAD_PX}px)`,
              }}
            />
          )}
        </>
      )}
    </div>
  );

  const page =
    onOpen && !onEditText ? (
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
