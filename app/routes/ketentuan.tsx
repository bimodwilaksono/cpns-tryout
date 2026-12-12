import { Link } from "react-router";

export function meta() {
  return [
    { title: "Ketentuan Layanan · TryoutCPNS" },
    {
      name: "description",
      content:
        "Ketentuan layanan penggunaan aplikasi simulasi latihan SKD CPNS 2026 TryoutCPNS.",
    },
  ];
}

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="border-b border-[var(--brand-navy-rule)] bg-[var(--brand-navy)] text-[var(--brand-navy-ink)]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/masuk"
            className="font-editorial text-lg font-bold tracking-tight text-white"
          >
            TryoutCPNS
          </Link>
          <nav className="flex items-center gap-4">
            <Link
              to="/privasi"
              className="text-sm font-medium text-[var(--brand-navy-ink)] underline-offset-4 hover:text-white hover:underline"
            >
              Kebijakan Privasi
            </Link>
            <Link
              to="/masuk"
              className="text-sm font-medium text-[var(--brand-navy-ink)] underline-offset-4 hover:text-white hover:underline"
            >
              Masuk
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-12">
        <article className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <div
            className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-editorial text-3xl font-bold text-[var(--brand-navy)]">
            Ketentuan Layanan
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Terakhir diperbarui: 12 Desember 2026
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-[var(--ink-primary)]">
            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                1. Penerimaan Ketentuan
              </h2>
              <p>
                Dengan mengakses atau menggunakan TryoutCPNS, Anda menyatakan
                telah membaca, memahami, dan menyetujui seluruh ketentuan
                layanan ini. Jika Anda tidak menyetujui salah satu bagian,
                mohon berhenti menggunakan aplikasi.
              </p>
              <p>
                Ketentuan ini berlaku bagi seluruh pengguna, baik yang masuk
                menggunakan akun Google maupun yang menggunakan Mode Tamu tanpa
                akun.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                2. Sifat Simulasi Latihan
              </h2>
              <p>
                TryoutCPNS adalah alat bantu simulasi latihan Seleksi Kompetensi
                Dasar (SKD) CPNS 2026. Aplikasi ini bukan portal resmi dan tidak
                terafiliasi dengan Badan Kepegawaian Negara (BKN) maupun
                Kementerian Pendayagunaan Aparatur Negara dan Reformasi
                Birokrasi (KemenPANRB).
              </p>
              <p>
                Skor dan pembahasan yang ditampilkan merupakan hasil perhitungan
                latihan, bukan hasil resmi seleksi. Referensi ambang batas pada
                aplikasi ini mengacu pada aturan latihan SKD CPNS 2026 dan dapat
                berbeda dari ketetapan resmi yang berlaku pada saat pendaftaran.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                3. Akun Google & Mode Tamu
              </h2>
              <p>
                Anda bertanggung jawab menjaga kerahasiaan akun Google yang
                digunakan untuk masuk, serta seluruh aktivitas yang terjadi
                melalui akun tersebut. Segera hubungi pengelola aplikasi jika
                Anda mengetahui adanya penggunaan akun tanpa izin.
              </p>
              <p>
                Saat masuk dengan akun, progres jawaban, waktu pengerjaan, skor
                bagian, dan riwayat hasil disimpan sehingga dapat dilanjutkan di
                perangkat lain. Mode Tamu hanya menyediakan pratinjau 15 soal
                tanpa menyimpan progres, jawaban, maupun riwayat hasil ke
                database. Data sesi tamu bersifat sementara dan berakhir saat
                jendela browser ditutup.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                4. Penggunaan yang Diperbolehkan & Larangan
              </h2>
              <p>
                Anda diperbolehkan menggunakan TryoutCPNS untuk latihan pribadi,
                termasuk mengerjakan paket soal, meninjau pembahasan, dan
                mengunduh laporan hasil untuk keperluan belajar.
              </p>
              <p>Anda dilarang:</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  menyalahgunakan layanan, termasuk mengunggah konten yang
                  melanggar hukum atau merugikan pengguna lain;
                </li>
                <li>
                  melakukan otomasi, pengambilan data secara massal, atau
                  scraping terhadap bank soal, pembahasan, maupun data layanan;
                </li>
                <li>
                  berupaya melewati batas keamanan, autentikasi, kuota, atau
                  pembatasan akses lain yang diterapkan pada aplikasi;
                </li>
                <li>
                  menyalin, menjual, atau mendistribusikan ulang materi latihan
                  untuk kepentingan komersial tanpa izin tertulis.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                5. Hak Kekayaan Intelektual
              </h2>
              <p>
                Bank soal, diagram figural, pembahasan, serta elemen tampilan
                TryoutCPNS disediakan untuk latihan pribadi. Seluruh hak atas
                materi tersebut tetap dimiliki oleh pengelola aplikasi atau
                pemberi lisensinya.
              </p>
              <p>
                Anda tidak diperkenankan memperbanyak, memodifikasi, atau
                menyebarluaskan materi latihan di luar penggunaan pribadi tanpa
                izin tertulis dari pengelola.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                6. Ketersediaan Layanan & Batasan Tanggung Jawab
              </h2>
              <p>
                Layanan disediakan "sebagaimana adanya" dan "sebagaimana
                tersedia". Kami berupaya menjaga ketersediaan dan ketepatan
                materi, namun tidak menjamin layanan bebas gangguan, bebas
                kesalahan, atau selalu tersedia setiap saat.
              </p>
              <p>
                TryoutCPNS tidak memberikan jaminan kelulusan seleksi resmi.
                Keputusan dan hasil seleksi sepenuhnya menjadi kewenangan
                penyelenggara resmi. Sepanjang diizinkan hukum yang berlaku,
                pengelola tidak bertanggung jawab atas kerugian tidak langsung
                yang timbul dari penggunaan atau ketidakmampuan menggunakan
                layanan.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)]">
                7. Perubahan Ketentuan & Kontak
              </h2>
              <p>
                Kami dapat memperbarui ketentuan layanan ini sewaktu-waktu.
                Perubahan berlaku sejak dipublikasikan pada halaman ini, dan
                tanggal pembaruan akan disesuaikan. Dengan tetap menggunakan
                layanan setelah perubahan, Anda dianggap menyetujui ketentuan
                yang berlaku.
              </p>
              <p>
                Pertanyaan mengenai ketentuan layanan dapat disampaikan kepada
                pengelola aplikasi melalui alamat email dukungan yang tertera
                pada layar persetujuan Google OAuth.
              </p>
            </section>
          </div>

          <div className="mt-8 border-t border-[var(--border-default)] pt-5 text-sm text-[var(--ink-secondary)]">
            <p>
              Baca juga:{" "}
              <Link
                to="/privasi"
                className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
              >
                Kebijakan Privasi
              </Link>
            </p>
            <p className="mt-2">
              Sudah memahami ketentuan ini?{" "}
              <Link
                to="/masuk"
                className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
              >
                Masuk ke TryoutCPNS
              </Link>
            </p>
          </div>
        </article>
      </main>
    </div>
  );
}
