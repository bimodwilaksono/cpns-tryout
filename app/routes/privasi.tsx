import { Link } from "react-router";

export function meta() {
  return [
    { title: "Kebijakan Privasi · TryoutCPNS" },
    {
      name: "description",
      content:
        "Kebijakan privasi penggunaan akun Google dan penyimpanan progres latihan pada aplikasi TryoutCPNS.",
    },
  ];
}

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="border-b border-[var(--navy-rule)] bg-[var(--brand-navy)] text-[var(--brand-navy-ink)]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/masuk"
            className="font-editorial text-lg font-bold tracking-tight text-white"
          >
            TryoutCPNS
          </Link>
          <Link
            to="/masuk"
            className="text-sm font-medium text-[var(--brand-navy-ink)] underline-offset-4 hover:text-white hover:underline"
          >
            Kembali ke Masuk
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-12">
        <article className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <div
            className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-editorial text-3xl font-bold text-[var(--brand-navy)]">
            Kebijakan Privasi
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Terakhir diperbarui: 12 Desember 2026
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-[var(--ink-primary)]">
            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                1. Informasi yang Kami Kumpulkan
              </h2>
              <p>
                Saat Anda masuk menggunakan akun Google, TryoutCPNS hanya meminta
                akses profil dasar (nama, alamat email, dan foto profil) melalui
                Google OAuth. Kami tidak meminta akses ke Google Drive, Gmail,
                kontak, atau layanan Google lainnya.
              </p>
              <p>
                Selama Anda mengerjakan latihan SKD dalam keadaan masuk, kami
                menyimpan progres jawaban, waktu pengerjaan, skor bagian (TWK,
                TIU, TKP), dan riwayat hasil agar Anda dapat melanjutkan tryout
                di perangkat lain serta mengunduh laporan PDF.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                2. Mode Tamu (Tanpa Akun)
              </h2>
              <p>
                Jika Anda memilih Mode Tamu (pratinjau 15 soal), kami tidak
                menyimpan akun, jawaban, maupun riwayat hasil Anda ke database.
                Data sesi tamu hanya berlaku sementara selama jendela browser
                terbuka.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                3. Penggunaan dan Perlindungan Data
              </h2>
              <p>
                Data akun dan riwayat latihan digunakan semata-mata untuk
                menjalankan fitur simulasi tryout, menghitung skor berdasarkan
                aturan latihan SKD CPNS 2026, serta menampilkan pembahasan soal
                kepada Anda. Kami tidak menjual, menyewakan, atau membagikan
                data pribadi Anda kepada pihak ketiga.
              </p>
              <p>
                Sesi login dilindungi menggunakan cookie HttpOnly yang aman, dan
                log operasional server secara otomatis menyamarkan data sensitif
                (seperti token, cookie, maupun alamat email).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                4. Penghapusan Data dan Kontak
              </h2>
              <p>
                Anda dapat menghentikan penggunaan layanan kapan saja atau
                meminta penghapusan akun beserta seluruh riwayat percobaan Anda
                dengan menghubungi pengelola aplikasi melalui alamat email
                dukungan yang tertera pada layar persetujuan Google OAuth.
              </p>
            </section>
          </div>
        </article>
      </main>
    </div>
  );
}
