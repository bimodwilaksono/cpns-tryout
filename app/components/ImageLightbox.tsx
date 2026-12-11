import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";

export interface ImageLightboxProps {
  assetId: string;
  altText: string;
  width?: number;
  height?: number;
  caption?: string | null;
  className?: string;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5] as const;

export function ImageLightbox({
  assetId,
  altText,
  width,
  height,
  caption,
  className = "",
}: ImageLightboxProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);

  const src = `/api/assets/${encodeURIComponent(assetId)}`;
  const zoom = ZOOM_STEPS[zoomIndex];

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setZoomIndex(0);
    }
  };

  return (
    <figure
      className={`rounded-lg border border-[var(--border-default)] bg-white p-3 ${className}`.trim()}
    >
      <div className="flex flex-col items-center gap-2">
        <div className="flex w-full justify-center overflow-x-auto bg-white">
          <img
            src={src}
            alt={altText}
            width={width && width > 0 ? width : undefined}
            height={height && height > 0 ? height : undefined}
            loading="lazy"
            className="h-auto max-h-80 max-w-full object-contain"
          />
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 pt-1">
          {caption ? (
            <figcaption className="text-xs text-[var(--ink-secondary)]">
              {caption}
            </figcaption>
          ) : (
            <span />
          )}

          <Dialog.Root open={open} onOpenChange={handleOpenChange}>
            <Dialog.Trigger asChild>
              <button
                type="button"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Perbesar gambar</span>
              </button>
            </Dialog.Trigger>

            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px]" />
              <Dialog.Content
                className="fixed inset-4 z-50 m-auto flex max-h-[90vh] max-w-4xl flex-col rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl focus:outline-none"
                aria-describedby={caption ? undefined : "lightbox-desc"}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3">
                  <Dialog.Title className="text-sm font-semibold text-[var(--ink-primary)]">
                    {caption || "Pratinjau Gambar Soal"}
                  </Dialog.Title>
                  {!caption && (
                    <Dialog.Description id="lightbox-desc" className="sr-only">
                      {altText || "Gambar soal yang diperbesar. Tekan Esc untuk menutup."}
                    </Dialog.Description>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setZoomIndex((idx) => Math.max(0, idx - 1))}
                      disabled={zoomIndex === 0}
                      aria-label="Perkecil gambar"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
                    >
                      <ZoomOut className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="min-w-12 text-center text-xs font-medium tabular-nums text-[var(--ink-secondary)]">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomIndex((idx) => Math.min(ZOOM_STEPS.length - 1, idx + 1))
                      }
                      disabled={zoomIndex === ZOOM_STEPS.length - 1}
                      aria-label="Perbesar gambar"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
                    >
                      <ZoomIn className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomIndex(0)}
                      disabled={zoomIndex === 0}
                      aria-label="Reset pembesaran"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Tutup pratinjau gambar"
                        className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </Dialog.Close>
                  </div>
                </div>

                <div className="flex-1 overflow-auto bg-white p-4">
                  <div className="flex min-h-full min-w-full items-center justify-center">
                    <img
                      src={src}
                      alt={altText}
                      style={{
                        transform: `scale(${zoom})`,
                        transformOrigin: "center center",
                      }}
                      className="max-h-[70vh] max-w-full object-contain transition-transform duration-150"
                    />
                  </div>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </figure>
  );
}
