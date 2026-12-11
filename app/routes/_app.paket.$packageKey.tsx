import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link, useLoaderData, useNavigate } from "react-router";
import { z } from "zod";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
} from "lucide-react";
import type { Route } from "./+types/_app.paket.$packageKey";
import { getDb } from "~/db";
import { listPublishedPackagesForGuest } from "~/lib/guest.server";
import { requirePageViewer } from "~/lib/session.server";
import { listPublishedPackages } from "~/services/attempts.server";

export function meta() {
  return [{ title: "Petunjuk & Mulai Tryout · TryoutCPNS" }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requirePageViewer(request);
  const db = getDb();
  const catalog =
    viewer.kind === "guest"
      ? await listPublishedPackagesForGuest(db)
      : await listPublishedPackages(db, viewer.user.id);

  const pkg = catalog.packages.find((p) => p.packageKey === params.packageKey);
  if (!pkg) {
    throw new Response("Paket tryout tidak ditemukan.", { status: 404 });
  }
  return {
    isGuest: viewer.kind === "guest",
    pkg,
    ruleProfiles: catalog.ruleProfiles,
    activeAttempt: catalog.activeAttempt,
  };
}

const startConfigSchema = z.object({
  ruleProfileCode: z.string().min(1, "Pilih jalur formasi terlebih dahulu."),
  extendedTime: z.boolean(),
  acknowledged: z.boolean().refine((val) => val === true, {
    message:
      "Centang konfirmasi bahwa waktu tryout berjalan terus dan tidak dapat dijeda.",
  }),
});

type StartConfigForm = z.infer<typeof startConfigSchema>;

export default function PackageInstructionsPage() {
  const { isGuest, pkg, ruleProfiles, activeAttempt } =
    useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const defaultProfileCode =
    ruleProfiles.find((r) => r.code === "umum")?.code ??
    ruleProfiles[0]?.code ??
    "umum";

  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<StartConfigForm>({
    resolver: zodResolver(startConfigSchema),
    defaultValues: {
      ruleProfileCode: defaultProfileCode,
      extendedTime: false,
      acknowledged: false,
    },
  });

  const selectedCode = watch("ruleProfileCode");
  const extendedTime = watch("extendedTime");
  const selectedProfile =
    ruleProfiles.find((r) => r.code === selectedCode) ?? ruleProfiles[0];

  const durationMinutes = selectedProfile
    ? Math.round(
        (extendedTime
          ? selectedProfile.extendedDurationSeconds
          : selectedProfile.standardDurationSeconds) / 60
      )
    : extendedTime
      ? 130
      : 100;

  const isActiveThisPackage = activeAttempt?.packageKey === pkg.packageKey;
  const hasOtherActiveAttempt =
    activeAttempt !== null && activeAttempt.packageKey !== pkg.packageKey;

  const onSubmit = async (values: StartConfigForm) => {
    setSubmitError(null);
    setIsStarting(true);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `start-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    try {
      if (isGuest) {
        const res = await fetch("/api/guest/start", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            packageKey: pkg.packageKey,
            ruleProfileCode: values.ruleProfileCode,
            extendedTime: values.extendedTime,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setSubmitError(
            data?.error?.message ?? "Gagal memulai pratinjau tamu. Silakan coba lagi."
          );
          setIsStarting(false);
          return;
        }
        sessionStorage.setItem(
          "tryoutcpns:guest:session",
          JSON.stringify(data)
        );
        navigate("/tryout/tamu");
        return;
      }

      const res = await fetch("/api/attempts", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          packageKey: pkg.packageKey,
          ruleProfileCode: values.ruleProfileCode,
          extendedTime: values.extendedTime,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.error?.code === "ACTIVE_ATTEMPT" && data?.error?.details?.activeAttemptId) {
          setSubmitError(
            "Anda masih memiliki tryout aktif yang sedang berlangsung. Selesaikan atau lanjutkan tryout tersebut terlebih dahulu."
          );
          idempotencyKeyRef.current = null;
          setIsStarting(false);
          return;
        }
        setSubmitError(
          data?.error?.message ?? "Gagal memulai tryout. Silakan coba lagi."
        );
        if (res.status >= 400 && res.status < 500) {
          idempotencyKeyRef.current = null;
        }
        setIsStarting(false);
        return;
      }

      navigate(`/tryout/${data.id}`);
    } catch {
      setSubmitError(
        "Koneksi terputus saat memulai tryout. Periksa jaringan lalu coba lagi."
      );
      setIsStarting(false);
    }
  };

  const sectionMinMap = new Map(
    (selectedProfile?.sections ?? []).map((s) => [s.section, s.sectionMin])
  );

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/paket"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] transition hover:text-[var(--brand-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Daftar Paket</span>
        </Link>
      </div>

      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
            {pkg.title}
          </h1>
          <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
            v{pkg.semver} · {pkg.regulationCode}
          </span>
        </div>
        <p className="text-sm text-[var(--ink-secondary)]">
          Petunjuk Pengerjaan & Pengaturan Jalur Ambang Batas SKD 2026
        </p>
      </header>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-base font-semibold text-[var(--ink-primary)]">
            Ringkasan Struktur Soal
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between border-b border-[var(--border-default)]/60 pb-2">
              <dt className="text-[var(--ink-secondary)]">TWK (Wawasan Kebangsaan)</dt>
              <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                {pkg.sectionCounts.TWK} soal (+5 / 0)
              </dd>
            </div>
            <div className="flex justify-between border-b border-[var(--border-default)]/60 pb-2">
              <dt className="text-[var(--ink-secondary)]">TIU (Intelegensi Umum)</dt>
              <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                {pkg.sectionCounts.TIU} soal (+5 / 0)
              </dd>
            </div>
            <div className="flex justify-between border-b border-[var(--border-default)]/60 pb-2">
              <dt className="text-[var(--ink-secondary)]">
                TKP (Karakteristik Pribadi)
              </dt>
              <dd className="tabular-nums font-medium text-[var(--ink-primary)]">
                {pkg.sectionCounts.TKP} soal (bobot 1–5, kosong 0)
              </dd>
            </div>
            <div className="flex justify-between border-b border-[var(--border-default)]/60 pb-2">
              <dt className="text-[var(--ink-secondary)]">Total Soal & Skor Maks</dt>
              <dd className="tabular-nums font-semibold text-[var(--ink-primary)]">
                {pkg.totalItems} soal · Maks {pkg.totalItems * 5}
              </dd>
            </div>
            <div className="flex justify-between pt-1">
              <dt className="text-[var(--ink-secondary)]">Durasi Dipilih</dt>
              <dd className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-[var(--brand-primary)]">
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>{durationMinutes} menit</span>
              </dd>
            </div>
          </dl>

          {selectedProfile && (
            <div className="mt-4 rounded-lg bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--ink-primary)]">
              <p className="font-semibold">
                Ambang Batas Latihan ({selectedProfile.label})
              </p>
              {selectedProfile.evaluationMode === "dynamic_not_evaluable" ? (
                <p className="mt-1 text-[var(--ink-secondary)]">
                  {selectedProfile.note ??
                    "Ambang batas jalur ini bersifat dinamis mengikuti nilai terendah pelamar dan ditampilkan secara informasional."}
                </p>
              ) : (
                <p className="mt-1 tabular-nums text-[var(--ink-secondary)]">
                  {sectionMinMap.get("TWK") !== null &&
                  sectionMinMap.get("TWK") !== undefined
                    ? `TWK ≥ ${sectionMinMap.get("TWK")} · `
                    : ""}
                  {sectionMinMap.get("TIU") !== null &&
                  sectionMinMap.get("TIU") !== undefined
                    ? `TIU ≥ ${sectionMinMap.get("TIU")}`
                    : ""}
                  {sectionMinMap.get("TKP") !== null &&
                  sectionMinMap.get("TKP") !== undefined
                    ? ` · TKP ≥ ${sectionMinMap.get("TKP")}`
                    : ""}
                  {selectedProfile.totalMin !== null
                    ? ` · Total Kumulatif ≥ ${selectedProfile.totalMin}`
                    : ""}
                </p>
              )}
              <p className="mt-1 text-[var(--ink-secondary)]">
                Referensi: {selectedProfile.authorityCode}
              </p>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-base font-semibold text-[var(--ink-primary)]">
            Aturan Pengerjaan
          </h2>
          <ul className="mt-3 space-y-2.5 text-sm text-[var(--ink-secondary)]">
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>
                Waktu berjalan terus mengikuti server dan{" "}
                <strong className="font-medium text-[var(--ink-primary)]">
                  tidak dapat dijeda
                </strong>{" "}
                setelah tryout dimulai.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>
                Anda dapat berpindah bebas antar bagian (TWK, TIU, TKP) dan
                menandai soal untuk ditinjau kembali.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>
                Jawaban disimpan otomatis ke akun Anda. Jika koneksi terputus
                atau berpindah perangkat, buka kembali sebelum batas waktu habis.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>
                Saat waktu berakhir, sistem mengumpulkan jawaban terakhir yang
                diterima server secara otomatis.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>
                Skor, evaluasi ambang batas latihan, pembahasan lengkap, dan
                ringkasan PDF tersedia setelah selesai.
              </span>
            </li>
          </ul>
        </section>
      </div>

      {isActiveThisPackage && activeAttempt ? (
        <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-tint)] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[var(--brand-primary)]">
                Tryout untuk paket ini sedang berlangsung
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-primary)]">
                Lanjutkan pengerjaan pada percobaan aktif Anda sebelum batas waktu
                server berakhir.
              </p>
            </div>
            <Link
              to={`/tryout/${activeAttempt.id}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              <span>Lanjutkan Tryout</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : hasOtherActiveAttempt && activeAttempt ? (
        <div className="rounded-xl border border-[var(--warn-accent)]/30 bg-[var(--warn-tint)] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[var(--warn-accent)]">
                Anda masih memiliki tryout aktif lain
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-primary)]">
                Selesaikan{" "}
                <strong className="font-semibold">
                  {activeAttempt.packageTitle}
                </strong>{" "}
                terlebih dahulu sebelum memulai paket baru.
              </p>
            </div>
            <Link
              to={`/tryout/${activeAttempt.id}`}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
            >
              <span>Lanjutkan Tryout Aktif</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit(onSubmit)(event);
          }}
          noValidate
          className="space-y-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6"
        >
          <h2 className="text-base font-semibold text-[var(--ink-primary)]">
            Konfigurasi Sebelum Memulai
          </h2>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="ruleProfileCode"
                className="block text-sm font-medium text-[var(--ink-primary)]"
              >
                Jalur Formasi (Ambang Batas 2026)
              </label>
              <Controller
                name="ruleProfileCode"
                control={control}
                render={({ field }) => (
                  <select
                    id="ruleProfileCode"
                    {...field}
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink-primary)]"
                  >
                    {ruleProfiles.map((profile) => (
                      <option key={profile.code} value={profile.code}>
                        {profile.label}
                      </option>
                    ))}
                  </select>
                )}
              />
              {errors.ruleProfileCode && (
                <p className="mt-1 text-xs text-[var(--danger-accent)]">
                  {errors.ruleProfileCode.message}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3.5">
              <Controller
                name="extendedTime"
                control={control}
                render={({ field }) => (
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)]"
                    />
                    <span className="text-sm">
                      <span className="font-medium text-[var(--ink-primary)]">
                        Aktifkan durasi {isGuest ? "20" : "130"} menit (Akomodasi
                        Disabilitas Netra)
                      </span>
                      <span className="mt-0.5 block text-xs text-[var(--ink-secondary)]">
                        Sesuai PermenPANRB 18/2026 Pasal 17 & KepmenPANRB 674/2026,
                        dapat dipilih secara independen dari jalur formasi.
                      </span>
                    </span>
                  </label>
                )}
              />
            </div>
          </div>

          <div
            className={`rounded-lg border p-3.5 ${
              errors.acknowledged
                ? "border-[var(--danger-accent)] bg-[var(--danger-tint)]/40"
                : "border-[var(--border-default)] bg-[var(--bg-subtle)]/50"
            }`}
          >
            <Controller
              name="acknowledged"
              control={control}
              render={({ field }) => (
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    id="acknowledged"
                    type="checkbox"
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)]"
                  />
                  <span className="text-sm text-[var(--ink-primary)]">
                    Saya memahami waktu tryout ({durationMinutes} menit) berjalan
                    terus dan tidak dapat dijeda setelah dimulai.
                  </span>
                </label>
              )}
            />
            {errors.acknowledged && (
              <p
                role="alert"
                className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[var(--danger-accent)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.acknowledged.message}</span>
              </p>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--danger-accent)]/30 bg-[var(--danger-tint)] p-3.5 text-sm text-[var(--danger-accent)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Batas waktu dihitung otomatis oleh server saat tombol diklik.</span>
            </p>
            <button
              type="submit"
              disabled={isStarting}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{isStarting ? "Mempersiapkan Tryout…" : "Mulai Tryout Sekarang"}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
