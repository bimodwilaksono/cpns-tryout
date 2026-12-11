import * as Dialog from "@radix-ui/react-dialog";
import { AlertCircle, CloudOff, Copy, RefreshCw } from "lucide-react";
import type { ItemEditState, SaveStatus } from "../types";

export interface StatusBannerProps {
  lifecycle: "loading" | "active" | "submitting" | "confirming_expiry" | "completed";
  saveStatus: SaveStatus;
  pendingCount: number;
  isOnline: boolean;
  isLeaderTab: boolean;
  sessionExpired: boolean;
  storageAvailable: boolean;
  conflicts: ItemEditState[];
  /** questionId -> 1-based display number */
  numberByQuestionId: Record<string, number>;
  onRetry: () => void;
  onClaimTab: () => void;
  onResolveConflict: (questionId: string, choice: "local" | "server") => void;
  onRefresh: () => void;
  onSessionResume: () => void;
}

function Banner({
  tone,
  children,
  role = "status",
}: {
  tone: "warn" | "danger" | "info";
  children: React.ReactNode;
  role?: "status" | "alert";
}) {
  const toneClass =
    tone === "danger"
      ? "border-[var(--danger-accent)] bg-[var(--danger-tint)] text-[var(--danger-accent)]"
      : tone === "warn"
        ? "border-[var(--warn-accent)] bg-[var(--warn-tint)] text-[var(--warn-accent)]"
        : "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]";
  return (
    <div
      role={role}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm ${toneClass}`}
    >
      {children}
    </div>
  );
}

const bannerButton =
  "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-current bg-white/70 px-3 py-1 text-sm font-medium hover:bg-white";

function choiceLabel(key: string | null, flagged: boolean): string {
  const answer = key ? `Opsi ${key}` : "Tanpa jawaban";
  return flagged ? `${answer} · ditandai` : answer;
}

function BlockingOverlay({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-[61] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl focus:outline-none"
        >
          <Dialog.Title className="text-lg font-semibold text-[var(--ink-primary)]">
            {title}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {description}
          </Dialog.Description>
          {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]";
const secondaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]";

export function StatusBanner(props: StatusBannerProps) {
  const {
    lifecycle,
    saveStatus,
    pendingCount,
    isOnline,
    isLeaderTab,
    sessionExpired,
    storageAvailable,
    conflicts,
    numberByQuestionId,
    onRetry,
    onClaimTab,
    onResolveConflict,
    onRefresh,
    onSessionResume,
  } = props;

  const banners: React.ReactNode[] = [];

  if (!isLeaderTab) {
    banners.push(
      <Banner key="tab" tone="warn">
        <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Tryout ini sedang terbuka di tab lain. Tab ini hanya bisa dibaca agar
          jawaban tidak saling menimpa.
        </span>
        <button type="button" onClick={onClaimTab} className={bannerButton}>
          Gunakan tab ini
        </button>
      </Banner>
    );
  }

  if (!isOnline) {
    banners.push(
      <Banner key="offline" tone="warn">
        <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Koneksi terputus. Jawaban disimpan sementara di perangkat ini
          {pendingCount > 0 ? ` (${pendingCount} soal menunggu)` : ""} dan akan
          dikirim saat terhubung kembali. Timer tetap berjalan.
        </span>
      </Banner>
    );
  } else if (saveStatus === "reconnecting") {
    banners.push(
      <Banner key="reconnecting" tone="warn">
        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Menyambungkan ulang dan mengirim {pendingCount} jawaban tertunda…
        </span>
      </Banner>
    );
  } else if (saveStatus === "error") {
    banners.push(
      <Banner key="error" tone="danger" role="alert">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Gagal menyimpan jawaban ke server. Jawaban Anda aman di perangkat ini
          dan akan dicoba lagi otomatis.
        </span>
        <button type="button" onClick={onRetry} className={bannerButton}>
          Coba lagi sekarang
        </button>
      </Banner>
    );
  }

  if (!storageAvailable) {
    banners.push(
      <Banner key="storage" tone="info">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Penyimpanan lokal peramban tidak tersedia. Jaga koneksi tetap stabil
          karena jawaban offline tidak dapat dipulihkan jika halaman ditutup.
        </span>
      </Banner>
    );
  }

  return (
    <>
      {banners.length > 0 && <div className="space-y-2">{banners}</div>}

      {conflicts.length > 0 && (
        <section
          aria-label="Perbedaan jawaban perlu dipilih"
          className="space-y-3 rounded-lg border border-[var(--warn-accent)] bg-[var(--warn-tint)] p-3 text-sm text-[var(--ink-primary)]"
        >
          <p className="font-semibold text-[var(--warn-accent)]">
            Jawaban berbeda antara perangkat ini dan server
          </p>
          {conflicts.map((item) => {
            const c = item.conflict;
            if (!c) return null;
            const number = numberByQuestionId[item.questionId] ?? "?";
            return (
              <fieldset
                key={item.questionId}
                className="rounded-md border border-[var(--border-default)] bg-white p-3"
              >
                <legend className="px-1 text-sm font-medium">
                  Soal {number}: pilih versi yang dipakai
                </legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onResolveConflict(item.questionId, "local")}
                  >
                    Perangkat ini:{" "}
                    {choiceLabel(
                      c.localChoice.selectedOptionKey,
                      c.localChoice.isFlagged
                    )}
                  </button>
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onResolveConflict(item.questionId, "server")}
                  >
                    Server:{" "}
                    {choiceLabel(
                      c.serverChoice.selectedOptionKey,
                      c.serverChoice.isFlagged
                    )}
                  </button>
                </div>
              </fieldset>
            );
          })}
        </section>
      )}

      {sessionExpired && lifecycle !== "completed" && (
        <BlockingOverlay
          title="Sesi masuk berakhir"
          description="Jawaban Anda tetap tersimpan di perangkat ini. Masuk kembali (di tab baru agar halaman ini tetap terbuka), lalu lanjutkan. Timer tryout tetap berjalan."
        >
          <a
            href="/masuk"
            target="_blank"
            rel="noreferrer"
            className={primaryButton}
          >
            Masuk kembali (tab baru)
          </a>
          <button type="button" onClick={onSessionResume} className={secondaryButton}>
            Saya sudah masuk — lanjutkan
          </button>
        </BlockingOverlay>
      )}

      {lifecycle === "confirming_expiry" && !sessionExpired && (
        isOnline ? (
          <BlockingOverlay
            title="Waktu Tryout Berakhir"
            description="Mengumpulkan jawaban dan mengonfirmasi hasil dengan server. Mohon tunggu sebentar…"
          >
            <button type="button" onClick={onRefresh} className={secondaryButton}>
              Periksa lagi
            </button>
          </BlockingOverlay>
        ) : (
          <BlockingOverlay
            title="Waktu Tryout Berakhir — Anda sedang offline"
            description="Hanya jawaban yang sudah diterima server sebelum batas waktu yang dihitung. Jawaban yang belum terkirim tidak dijanjikan akan diterima. Sambungkan internet untuk melihat hasil."
          >
            <button type="button" onClick={onRefresh} className={primaryButton}>
              Periksa hasil saat terhubung
            </button>
          </BlockingOverlay>
        )
      )}
    </>
  );
}
