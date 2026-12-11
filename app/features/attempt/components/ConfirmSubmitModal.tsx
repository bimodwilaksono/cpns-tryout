import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle } from "lucide-react";
import { formatClock } from "../format";

export interface ConfirmSubmitModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  totalCount: number;
  answeredCount: number;
  unansweredCount: number;
  flaggedCount: number;
  remainingMs: number;
  pendingCount: number;
  isOnline: boolean;
  submitting: boolean;
  errorMessage: string | null;
  onJumpUnanswered: () => void;
  onJumpFlagged: () => void;
  onConfirm: () => void;
}

const linkButton =
  "min-h-9 rounded-md px-2 text-sm font-medium text-[var(--brand-primary)] underline underline-offset-2 hover:bg-[var(--brand-tint)]";

export function ConfirmSubmitModal({
  open,
  onOpenChange,
  totalCount,
  answeredCount,
  unansweredCount,
  flaggedCount,
  remainingMs,
  pendingCount,
  isOnline,
  submitting,
  errorMessage,
  onJumpUnanswered,
  onJumpFlagged,
  onConfirm,
}: ConfirmSubmitModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !submitting && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl focus:outline-none">
          <div className="border-b border-[var(--border-default)] px-6 pb-4 pt-5">
            <Dialog.Title className="font-editorial text-lg font-bold text-[var(--ink-primary)]">
              Selesaikan Tryout?
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-[var(--ink-secondary)]">
              Ringkasan sebelum dikumpulkan. Setelah dikumpulkan, jawaban tidak
              dapat diubah.
            </Dialog.Description>
          </div>

          <div className="px-6 py-4">
            <ul className="divide-y divide-[var(--border-default)] text-sm text-[var(--ink-primary)]">
              <li className="flex items-center justify-between gap-2 py-2.5">
                <span>Terjawab</span>
                <span className="font-semibold tabular-nums">
                  {answeredCount} / {totalCount}
                </span>
              </li>
              <li className="flex items-center justify-between gap-2 py-2.5">
                <span>
                  Belum dijawab:{" "}
                  <span className="font-semibold tabular-nums">
                    {unansweredCount} soal
                  </span>
                </span>
                {unansweredCount > 0 && (
                  <button type="button" onClick={onJumpUnanswered} className={linkButton}>
                    Lihat soal kosong
                  </button>
                )}
              </li>
              <li className="flex items-center justify-between gap-2 py-2.5">
                <span>
                  Ditandai:{" "}
                  <span className="font-semibold tabular-nums">
                    {flaggedCount} soal
                  </span>
                </span>
                {flaggedCount > 0 && (
                  <button type="button" onClick={onJumpFlagged} className={linkButton}>
                    Lihat soal ditandai
                  </button>
                )}
              </li>
              <li className="flex items-center justify-between gap-2 py-2.5">
                <span>Sisa waktu</span>
                <span className="font-semibold tabular-nums">
                  {formatClock(remainingMs)}
                </span>
              </li>
            </ul>

            {!isOnline ? (
              <p
                role="alert"
                className="mt-4 flex gap-2 rounded-lg border border-[var(--flag-accent)] bg-[var(--flag-tint)] p-3 text-sm text-[var(--flag-accent)]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                Anda sedang offline. Sambungkan internet untuk mengumpulkan hasil;
                jawaban Anda tetap tersimpan di perangkat ini.
              </p>
            ) : pendingCount > 0 ? (
              <p className="mt-4 flex gap-2 rounded-lg border border-[var(--flag-accent)] bg-[var(--flag-tint)] p-3 text-sm text-[var(--flag-accent)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {pendingCount} jawaban belum tersinkron. Kami akan menyinkronkannya
                lebih dulu sebelum mengumpulkan.
              </p>
            ) : null}

            {errorMessage && (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-[var(--danger-accent)] bg-[var(--danger-tint)] p-3 text-sm text-[var(--danger-accent)]"
              >
                {errorMessage}
              </p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-default)] px-6 py-4 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <button
                type="button"
                disabled={submitting}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-white px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
              >
                Kembali Mengerjakan
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              disabled={submitting || !isOnline}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
            >
              {submitting ? "Mengumpulkan…" : "Ya, Kumpulkan Hasil"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}