import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link, useLoaderData, useNavigate } from "react-router";
import { z } from "zod";
import { AlertCircle, ArrowLeft } from "lucide-react";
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

  const compositionRows = [
    ["TWK, Tes Wawasan Kebangsaan", pkg.sectionCounts.TWK],
    ["TIU, Tes Intelegensi Umum", pkg.sectionCounts.TIU],
    ["TKP, Tes Karakteristik Pribadi", pkg.sectionCounts.TKP],
  ] as const;

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/paket"
          className="inline-flex items-center gap-1.5 py-1 text-sm font-medium text-[var(--ink-secondary)] transition hover:text-[var(--brand-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Daftar Paket</span>
        </Link>
      </div>

      <div className="lg:grid lg:grid-cols-[1fr_360px] lg:items-start lg:gap-8">
        <div className="space-y-7">
          <header className="space-y-2">
            <div
              className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
              aria-hidden="true"
            />
            <h1 className="font-editorial text-3xl font-bold leading-tight text-[var(--brand-navy)]">
              {pkg.title}
            </h1>
            <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
              v{pkg.semver} · {pkg.regulationCode}
            </p>
            <p className="max-w-2xl text-sm leading-relaxed text-[var(--ink-secondary)]">
              {isGuest ? (
                <>
                  Pratinjau Mode Tamu berisi {pkg.totalItems} soal dari paket
                  lengkap 110 soal. Kerjakan berurutan atau tandai soal yang
                  ingin ditinjau lagi sebelum waktu habis.
                </>
              ) : (
                <>
                  Satu paket berisi {pkg.totalItems} soal sesuai KepmenPANRB
                  Nomor 674 Tahun 2026. Kerjakan berurutan atau tandai soal yang
                  ingin ditinjau lagi sebelum waktu habis.
                </>
              )}
            </p>
          </header>

          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Komposisi soal dan skor maksimum paket
            </caption>
            <thead>
              <tr className="bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                <th scope="col" className="px-3 py-2 font-normal">
                  Bagian
                </th>
                <th scope="col" className="px-3 py-2 text-right font-normal">
                  Jumlah soal
                </th>
                <th scope="col" className="px-3 py-2 text-right font-normal">
                  Skor maksimum
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]/70">
              {compositionRows.map(([label, count]) => (
                <tr key={label}>
                  <td className="px-3 py-3 text-[var(--ink-primary)]">{label}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-[var(--ink-primary)]">
                    {count} soal
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[var(--ink-primary)]">
                    {count * 5}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-[var(--brand-navy)] font-semibold text-[var(--brand-primary)]">
                <td className="px-3 py-3">Total satu paket</td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {pkg.totalItems} soal
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {pkg.totalItems * 5}
                </td>
              </tr>
            </tbody>
          </table>

          {selectedProfile && (
            <div className="rounded-md border-l-[3px] border-l-[var(--accent-terracotta)] bg-[var(--bg-subtle)] p-4 text-sm">
              <p className="font-semibold text-[var(--ink-primary)]">
                Ambang batas latihan, jalur {selectedProfile.label}
              </p>
              {selectedProfile.evaluationMode === "dynamic_not_evaluable" ? (
                <p className="mt-1.5 leading-relaxed text-[var(--ink-secondary)]">
                  {selectedProfile.note ??
                    "Ambang batas jalur ini bersifat dinamis mengikuti nilai terendah pelamar dan ditampilkan secara informasional."}
                </p>
              ) : (
                <p className="mt-1.5 leading-relaxed tabular-nums text-[var(--ink-secondary)]">
                  {sectionMinMap.get("TWK") !== null &&
                  sectionMinMap.get("TWK") !== undefined
                    ? `TWK minimal ${sectionMinMap.get("TWK")}, `
                    : ""}
                  {sectionMinMap.get("TIU") !== null &&
                  sectionMinMap.get("TIU") !== undefined
                    ? `TIU minimal ${sectionMinMap.get("TIU")}, `
                    : ""}
                  {sectionMinMap.get("TKP") !== null &&
                  sectionMinMap.get("TKP") !== undefined
                    ? `TKP minimal ${sectionMinMap.get("TKP")}. `
                    : ""}
                  {selectedProfile.totalMin !== null
                    ? `Total kumulatif minimal ${selectedProfile.totalMin}.`
                    : ""}{" "}
                  Bagian yang belum mencapai ambang ditandai Belum memenuhi pada
                  halaman hasil, bukan dianggap gugur.
                </p>
              )}
              <p className="mt-1.5 text-xs text-[var(--ink-secondary)]">
                Referensi: {selectedProfile.authorityCode}
              </p>
            </div>
          )}

          <section aria-labelledby="petunjuk-heading">
            <h2
              id="petunjuk-heading"
              className="font-editorial text-2xl font-bold text-[var(--brand-navy)]"
            >
              Petunjuk pengerjaan
            </h2>
            <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[var(--ink-secondary)] marker:font-semibold marker:text-[var(--accent-terracotta)]">
              <li>
                Waktu berjalan otomatis sejak Anda menekan Mulai Tryout Sekarang
                dan{" "}
                <strong className="font-medium text-[var(--ink-primary)]">
                  tidak dapat dijeda
                </strong>
                .
              </li>
              <li>
                Tombol Tandai menandai soal untuk ditinjau lagi, jawabannya tetap
                tersimpan.
              </li>
              <li>
                Anda bebas berpindah bagian antara TWK, TIU, dan TKP selama waktu
                tersisa.
              </li>
              <li>
                Jawaban disimpan otomatis ke akun Anda. Jika koneksi terputus atau
                berpindah perangkat, buka kembali sebelum batas waktu habis.
              </li>
              <li>
                Saat waktu berakhir, sistem mengumpulkan jawaban terakhir yang
                diterima server secara otomatis.
              </li>
              <li>
                Skor, evaluasi ambang batas latihan, pembahasan lengkap, dan
                ringkasan PDF tersedia setelah selesai.
              </li>
            </ol>
          </section>
        </div>

        <aside className="mt-8 lg:sticky lg:top-20 lg:mt-0">
          {isActiveThisPackage && activeAttempt ? (
            <div className="rounded-md border border-[var(--flag-accent)]/30 border-l-[3px] border-l-[var(--accent-terracotta)] bg-[var(--flag-tint)] p-5">
              <h2 className="text-base font-semibold text-[var(--flag-accent)]">
                Tryout untuk paket ini sedang berlangsung
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-primary)]">
                Lanjutkan pengerjaan pada percobaan aktif Anda sebelum batas waktu
                server berakhir.
              </p>
              <Link
                to={`/tryout/${activeAttempt.id}`}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
              >
                Lanjutkan Tryout
              </Link>
            </div>
          ) : hasOtherActiveAttempt && activeAttempt ? (
            <div className="rounded-md border border-[var(--flag-accent)]/30 border-l-[3px] border-l-[var(--accent-terracotta)] bg-[var(--flag-tint)] p-5">
              <h2 className="text-base font-semibold text-[var(--flag-accent)]">
                Anda masih memiliki tryout aktif lain
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-primary)]">
                Selesaikan{" "}
                <strong className="font-semibold">
                  {activeAttempt.packageTitle}
                </strong>{" "}
                terlebih dahulu sebelum memulai paket baru.
              </p>
              <Link
                to={`/tryout/${activeAttempt.id}`}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)]"
              >
                Lanjutkan Tryout Aktif
              </Link>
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
              <div>
                <div
                  className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
                  aria-hidden="true"
                />
                <label
                  htmlFor="ruleProfileCode"
                  className="font-editorial mt-4 block text-xl font-bold text-[var(--brand-navy)]"
                >
                  Jalur formasi 2026
                </label>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Ambang batas mengikuti jalur yang Anda pilih.
                </p>
              </div>

              <div>
                <Controller
                  name="ruleProfileCode"
                  control={control}
                  render={({ field }) => (
                    <select
                      id="ruleProfileCode"
                      {...field}
                      className="block min-h-[44px] w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink-primary)]"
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

              <div className="border-t border-[var(--border-default)] pt-4">
                <p className="text-sm font-medium text-[var(--ink-primary)]">
                  Durasi pengerjaan
                </p>
                <Controller
                  name="extendedTime"
                  control={control}
                  render={({ field }) => (
                    <label className="mt-2 flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={field.value}
                        onChange={(e) => field.onChange(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--brand-primary)]"
                      />
                      <span className="text-sm">
                        <span className="font-medium text-[var(--ink-primary)]">
                          {isGuest ? "20" : "130"} menit, akomodasi disabilitas
                          netra
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-[var(--ink-secondary)]">
                          Standar {isGuest ? "15" : "100"} menit untuk peserta
                          tanpa akomodasi. Sesuai PermenPANRB 18/2026 Pasal 17
                          & KepmenPANRB 674/2026.
                        </span>
                      </span>
                    </label>
                  )}
                />
              </div>

              <div
                className={`rounded-md border p-3.5 ${
                  errors.acknowledged
                    ? "border-[var(--danger-accent)] bg-[var(--danger-tint)]/40"
                    : "border-[var(--border-default)] bg-[var(--bg-subtle)]/50"
                }`}
              >
                <Controller
                  name="acknowledged"
                  control={control}
                  render={({ field }) => (
                    <label className="flex items-start gap-3">
                      <input
                        id="acknowledged"
                        type="checkbox"
                        checked={field.value}
                        onChange={(e) => field.onChange(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--brand-primary)]"
                      />
                      <span className="text-sm leading-relaxed text-[var(--ink-primary)]">
                        Saya memahami waktu tryout ({durationMinutes} menit)
                        berjalan terus dan tidak dapat dijeda setelah dimulai.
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
                  className="flex items-start gap-2 rounded-md border border-[var(--danger-accent)]/30 bg-[var(--danger-tint)] p-3.5 text-sm text-[var(--danger-accent)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isStarting}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[var(--brand-primary)] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-hover)] disabled:opacity-60"
              >
                {isStarting ? "Mempersiapkan Tryout…" : "Mulai Tryout Sekarang"}
              </button>

              <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                Batas waktu dihitung otomatis oleh server saat tombol diklik, dan
                pengerjaan dikumpulkan otomatis saat waktu habis.
              </p>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}