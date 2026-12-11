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
  headingRef: RefObject<HTMLHeadingElement | null>;
}

export function QuestionStimulus({
  item,
  number,
  total,
  isFlagged,
  headingRef,
}: QuestionStimulusProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-0.5">
        <p className="text-sm font-semibold text-[var(--brand-primary)]">
          {SECTION_LABELS[item.section]} ({item.section})
        </p>
        <p className="text-xs text-[var(--ink-secondary)]">
          Soal {number} dari {total}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold text-[var(--ink-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          Soal {number}
        </h2>
        {item.subtopicLabel && (
          <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
            {item.subtopicLabel}
          </span>
        )}
        {isFlagged && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--flag-accent)] bg-[var(--flag-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--flag-accent)]">
            <Flag className="h-3 w-3" aria-hidden="true" />
            Ditandai
          </span>
        )}
      </div>

      <div className="max-w-full overflow-x-auto">
        <div className="min-w-0 text-base leading-relaxed text-[var(--ink-primary)]">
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
