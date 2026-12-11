import { ambianceLook, type AmbianceId } from "@/lib/print/ambiances";
import { FRAME_FONT_FAMILY } from "@/lib/print/fonts";
import {
  FRAME_BACKGROUNDS,
  FRAME_FONTS,
  FRAME_TEXT_COLORS,
  type FrameTextColor,
} from "@/lib/print/layout";

/**
 * A small print in an ambiance (SCRUM-89, 90): its light paper, « Aa » in its
 * font and colour. « Personnalisée » takes the event's image and colour; until
 * the image arrives, its plain colour shows.
 */
export function AmbianceSwatch({
  id,
  custom,
  className = "w-full",
}: {
  id: AmbianceId;
  custom: { textColor: FrameTextColor; imageUrl: string | null };
  className?: string;
}) {
  const look = ambianceLook(id, custom);
  return (
    <span
      aria-hidden
      className={`flex aspect-[2/3] items-end justify-center rounded-md border border-border bg-cover bg-center pb-1.5 ${className}`}
      style={{
        backgroundColor: FRAME_BACKGROUNDS[look.background].color,
        backgroundImage: look.backgroundSrc
          ? `url("${look.backgroundSrc}")`
          : undefined,
      }}
    >
      <span
        className="text-lg leading-none"
        style={{
          fontFamily: FRAME_FONT_FAMILY[look.font],
          fontWeight: FRAME_FONTS[look.font].weight,
          color: FRAME_TEXT_COLORS[look.textColor].line1,
        }}
      >
        Aa
      </span>
    </span>
  );
}
