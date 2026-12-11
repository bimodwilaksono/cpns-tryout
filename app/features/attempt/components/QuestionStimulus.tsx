import type { RefObject } from "react";
import { Flag } from "lucide-react";
import { ImageLightbox } from "~/components/ImageLightbox";
import { RichMathText } from "~/components/RichMathText";
import { SECTION_LABELS } from "../format";
import type { AttemptItemView } from "../types";

export interface QuestionStimulusProps {
  item: AttemptItemView;
  number: number;
  total: number;
  isFlagged: boolean;
  /** Short save/answer status shown in the metadata row, e.g. "Belum dijawab, tersimpan otomatis". */
  statusNote?: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

export function QuestionStimulus({
  item,
  number,
  total,
  isFlagged,
  statusNote,
  headingRef,
}: QuestionStimulusProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--border-default)] pb-2">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-sm font-semibold text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            Soal {number}
            <span
              aria-hidden="true"
              className="font-normal text-[var(--ink-secondary)]"
            >
              {" "}
              dari {total}
            </span>
          </h2>
          <p className="flex items-center gap-3 text-xs text-[var(--ink-secondary)]">
            {isFlagged && (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--flag-accent)]">
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                Ditandai
              </span>
            )}
            {statusNote && <span>{statusNote}</span>}
          </p>
        </div>
        <p className="text-sm text-[var(--ink-secondary)]">
          {item.section} · {item.subtopicLabel ?? SECTION_LABELS[item.section]}
        </p>
      </div>

      <div className="max-w-full overflow-x-auto">
        <div className="max-w-[68ch] text-base leading-relaxed text-[var(--ink-primary)]">
          <RichMathText text={item.stem} mathFormat={item.mathFormat} />
        </div>
      </div>

      {item.stemImages.length > 0 && (
        <div className="space-y-3">
          {item.stemImages.map((img) => (
            <ImageLightbox
              key={img.assetId}
              assetId={img.assetId}
              altText={img.altText}
              width={img.width}
              height={img.height}
              caption={img.caption}
            />
          ))}
        </div>
      )}
    </div>
  );
}