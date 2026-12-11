import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

export interface ShortcutRow {
  keys: string[];
  action: string;
}

export const EXAM_SHORTCUTS: ShortcutRow[] = [
  { keys: ["A", "E"], action: "Pilih jawaban A sampai E" },
  { keys: ["1", "5"], action: "Pilih jawaban angka 1 sampai 5" },
  { keys: ["Backspace", "0"], action: "Hapus pilihan jawaban" },
  { keys: ["F"], action: "Tandai / lepas tanda untuk ditinjau" },
  { keys: ["→", "N"], action: "Soal berikutnya" },
  { keys: ["←", "P"], action: "Soal sebelumnya" },
  { keys: ["G"], action: "Buka / fokus ke navigasi soal" },
  { keys: ["?"], action: "Buka atau tutup bantuan pintasan" },
  { keys: ["Esc"], action: "Tutup dialog atau panel yang terbuka" },
];

export const REVIEW_SHORTCUTS: ShortcutRow[] = [
  { keys: ["→"], action: "Soal berikutnya pada filter aktif" },
  { keys: ["←"], action: "Soal sebelumnya pada filter aktif" },
  { keys: ["?"], action: "Buka atau tutup bantuan pintasan" },
  { keys: ["Esc"], action: "Tutup dialog yang terbuka" },
];

export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
  shortcuts = EXAM_SHORTCUTS,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcuts?: ShortcutRow[];
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl focus:outline-none">
          <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] px-6 pb-4 pt-5">
            <Dialog.Title className="font-editorial text-lg font-bold text-[var(--ink-primary)]">
              Pintasan Keyboard
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Tutup"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-strong)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div className="px-6 py-4">
            <Dialog.Description className="text-sm text-[var(--ink-secondary)]">
              Pintasan tidak aktif saat Anda mengetik di kolom teks.
            </Dialog.Description>
            <dl className="mt-3 divide-y divide-[var(--border-default)]">
              {shortcuts.map((row) => (
                <div
                  key={row.action}
                  className="flex items-center justify-between gap-4 py-2.5"
                >
                  <dt className="flex shrink-0 flex-wrap gap-1">
                    {row.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--ink-primary)]"
                      >
                        {k}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="text-right text-sm text-[var(--ink-primary)]">
                    {row.action}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}