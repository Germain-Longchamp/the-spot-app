"use client";

import { useEffect, useState } from "react";
import { filterThumbnails, PHOTO_FILTER_IDS, PHOTO_FILTERS, type PhotoFilter } from "@/lib/guest/photo-filters";

/**
 * The row of filters on « Votre photo » (SCRUM-86): the guest's own photo,
 * small, in each filter. Real buttons, the chosen one announced as pressed;
 * the row scrolls sideways on a narrow phone.
 */
export function PhotoFilters({
  photo,
  value,
  onChange,
}: {
  photo: Blob;
  value: PhotoFilter;
  onChange: (filter: PhotoFilter) => void;
}) {
  // Computed once, on a small copy: never a wait on a slow phone.
  const [thumbs, setThumbs] = useState<Record<PhotoFilter, string> | null>(null);
  useEffect(() => {
    let active = true;
    filterThumbnails(photo).then(
      (result) => active && setThumbs(result),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [photo]);

  return (
    <div
      role="group"
      aria-label="Filtre de la photo"
      data-testid="photo-filters"
      className="-mx-2 flex shrink-0 gap-2 overflow-x-auto px-2 pb-0.5 [scrollbar-width:none]"
    >
      {PHOTO_FILTER_IDS.map((id) => {
        const pressed = id === value;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={pressed}
            data-testid={`photo-filter-${id}`}
            onClick={() => onChange(id)}
            className="flex min-w-11 shrink-0 flex-col items-center gap-0.5 text-[11px] leading-tight"
          >
            <span
              className={`block size-11 overflow-hidden rounded-lg border-2 bg-divider ${
                pressed ? "border-accent" : "border-transparent"
              }`}
            >
              {thumbs && (
                // A data URL made on the phone: nothing to optimise.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbs[id]} alt="" className="size-full object-cover" />
              )}
            </span>
            <span className={`whitespace-nowrap ${pressed ? "font-semibold text-foreground" : "text-muted"}`}>
              {PHOTO_FILTERS[id].label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
