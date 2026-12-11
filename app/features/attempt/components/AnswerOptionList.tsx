import { useId } from "react";
import { Check } from "lucide-react";
import { RichMathText } from "~/components/RichMathText";
import type { AttemptItemView } from "../types";

export interface AnswerOptionListProps {
  item: AttemptItemView;
  selectedKey: string | null;
  disabled: boolean;
  onSelect: (optionKey: string) => void;
}

export function AnswerOptionList({
  item,
  selectedKey,
  disabled,
  onSelect,
}: AnswerOptionListProps) {
  const groupId = useId();
  return (
    <fieldset className="min-w-0 space-y-2.5" disabled={disabled}>
      <legend className="sr-only">
        Pilihan jawaban untuk soal {item.position}
      </legend>
      {item.options.map((opt) => {
        const inputId = `${groupId}-${opt.key}`;
        const checked = selectedKey === opt.key;
        return (
          <div key={opt.key} className="relative">
            <input
              id={inputId}
              type="radio"
              name={`answer-${item.id}`}
              value={opt.key}
              checked={checked}
              disabled={disabled}
              onChange={() => onSelect(opt.key)}
              className="peer sr-only"
            />
            <label
              htmlFor={inputId}
              className={`flex min-h-[56px] cursor-pointer items-start gap-3 rounded-lg px-3 py-3.5 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] peer-disabled:cursor-not-allowed peer-disabled:opacity-70 ${
                checked
                  ? "border-2 border-[var(--brand-primary)] bg-[var(--brand-tint)]"
                  : "border border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-sm font-semibold ${
                  checked
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                }`}
              >
                {opt.key}
              </span>
              <span className="min-w-0 flex-1 space-y-2 text-base leading-relaxed text-[var(--ink-primary)]">
                <span className="sr-only">Opsi {opt.key}: </span>
                <RichMathText text={opt.text} mathFormat={item.mathFormat} />
                {opt.imageAssetId && (
                  <img
                    src={`/api/assets/${encodeURIComponent(opt.imageAssetId)}`}
                    alt={opt.imageAltText ?? `Gambar opsi ${opt.key}`}
                    loading="lazy"
                    className="block h-auto max-h-48 max-w-full rounded border border-[var(--border-default)] bg-white"
                  />
                )}
              </span>
              {checked && (
                <>
                  <Check
                    className="mt-1 h-5 w-5 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <span className="sr-only">(dipilih)</span>
                </>
              )}
            </label>
          </div>
        );
      })}
    </fieldset>
  );
}