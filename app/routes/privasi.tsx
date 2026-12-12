import { Link } from "react-router";

export function meta() {
  return [
    { title: "Kebijakan Privasi · TryoutCPNS" },
    {
      name: "description",
      content:
        "Kebijakan Privasi TryoutCPNS: data Google OAuth dasar, penyimpanan riwayat latihan SKD, mode tamu tanpa akun, keamanan sesi, dan hak penghapusan data.",
    },
  ];
}

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="border-b border-[var(--brand-navy-rule)] bg-[var(--brand-navy)] text-[var(--brand-navy-ink)]">
        <div className="mx-auto flex min-h-14 max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link
            to="/masuk"
            className="font-editorial text-lg font-bold tracking-tight text-white"
          >
            TryoutCPNS
          </Link>
          <nav
            aria-label="Navigasi halaman"
            className="flex items-center gap-4 text-sm font-medium sm:gap-6"
          >
            <Link
              to="/ketentuan"
              className="text-[var(--brand-navy-ink)] underline-offset-4 hover:text-white hover:underline"
            >
              Ketentuan Layanan
            </Link>
            <Link
              to="/masuk"
              className="rounded-md border border-[var(--brand-navy-ink)] px-3 py-1.5 text-[var(--brand-navy-ink)] underline-offset-4 hover:bg-white hover:text-[var(--brand-navy)] hover:no-underline"
            >
              Masuk
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-12">
        <article className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm sm:p-10">
          <div
            className="h-[3px] w-7 bg-[var(--accent-terracotta)]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-editorial text-3xl font-bold tracking-tight text-[var(--brand-navy)] sm:text-4xl">
            Kebijakan Privasi
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Terakhir diperbarui: 12 Desember 2026
          </p>
          <p className="mt-4 text-sm leading-7 text-[var(--ink-secondary)]">
            Kebijakan ini menjelaskan data apa yang diproses saat Anda
            menggunakan TryoutCPNS, mengapa data tersebut diperlukan, dan
            pilihan yang tersedia bagi Anda. Kami berupaya menulisnya dengan
            bahasa yang jelas dan tidak berbelit.
          </p>

          <div className="mt-8 space-y-8 text-sm leading-7 text-[var(--ink-primary)]">
            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                1. Ruang Lingkup &amp; Identitas Layanan
              </h2>
              <p>
                TryoutCPNS adalah aplikasi latihan mandiri untuk Seleksi
                Kompetensi Dasar (SKD) CPNS 2026. TryoutCPNS bukan layanan
                resmi Badan Kepegawaian Negara (BKN) maupun Kementerian
                Pendayagunaan Aparatur Negara dan Reformasi Birokrasi
                (KemenPANRB). Seluruh soal, skor, dan pembahasan di sini
                bersifat simulasi untuk keperluan belajar, bukan pengganti
                informasi atau pengumuman resmi instansi.
              </p>
              <p>
                Kebijakan ini berlaku untuk halaman publik TryoutCPNS, termasuk
                halaman Kebijakan Privasi dan Ketentuan Layanan, serta untuk
                penggunaan Mode Tamu dan akun yang terhubung dengan Google.
                Dengan menggunakan layanan, Anda menyetujui praktik yang
                dijelaskan dalam kebijakan ini.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                2. Data yang Dikumpulkan melalui Google OAuth
              </h2>
              <p>
                Saat Anda memilih masuk dengan Google, TryoutCPNS hanya meminta
                scope dasar <code>openid</code>, <code>email</code>, dan{" "}
                <code>profile</code>. Dari scope tersebut kami menerima nama
                tampilan, alamat email, dan URL foto profil Anda. Data ini
                dipakai untuk membuat serta mengenali akun, menampilkan nama dan
                foto pada antarmuka, dan menghubungkan riwayat latihan dengan
                akun yang tepat.
              </p>
              <p>
                Kami tidak meminta dan tidak memperoleh akses ke Google Drive,
                Gmail, Kontak, Kalender, atau layanan Google lainnya. Kami juga
                tidak pernah melihat atau menyimpan kata sandi akun Google Anda.
                Token sesi disimpan di sisi server hanya untuk menjaga status
                masuk selama Anda menggunakan layanan.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                3. Data Latihan &amp; Riwayat Tryout
              </h2>
              <p>
                Bagi pengguna yang masuk, kami menyimpan data yang dibutuhkan
                agar latihan dapat dilanjutkan dan dianalisis, yaitu:
              </p>
              <ul className="list-disc space-y-1.5 pl-5 marker:text-[var(--accent-terracotta)]">
                <li>jawaban yang Anda pilih untuk setiap soal;</li>
                <li>
                  waktu mulai, waktu selesai, dan durasi pengerjaan setiap
                  percobaan;
                </li>
                <li>
                  skor per bagian TWK, TIU, dan TKP beserta skor total
                  berdasarkan aturan penilaian simulasi;
                </li>
                <li>
                  riwayat percobaan, pembahasan soal, dan berkas laporan PDF yang
                  Anda ekspor.
                </li>
              </ul>
              <p>
                Data tersebut digunakan semata-mata untuk menjalankan fitur
                tryout, menghitung skor, menampilkan pembahasan, menyusun
                laporan hasil, dan menampilkan riwayat pada halaman akun Anda.
                Kami tidak menjual, menyewakan, atau membagikan data pribadi
                Anda kepada pihak ketiga untuk tujuan pemasaran.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                4. Mode Tamu Tanpa Akun
              </h2>
              <p>
                Mode Tamu memberi Anda pratinjau 15 soal tanpa membuat akun atau
                masuk dengan Google. Pada mode ini tidak ada data yang disimpan
                secara permanen di database. Jawaban dan status pengerjaan hanya
                berada di sesi browser selama tab atau jendela browser masih
                terbuka.
              </p>
              <p>
                Menutup tab, memuat ulang halaman, atau mengakhiri sesi browser
                akan menghapus data tamu tersebut. Karena itu, Mode Tamu tidak
                menghasilkan riwayat permanen, pembahasan tersimpan, maupun
                ekspor PDF. Anda dapat beralih masuk dengan Google kapan saja
                untuk menyimpan progres secara permanen.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                5. Keamanan, Cookie, &amp; Logging Non-Sensitif
              </h2>
              <p>
                Sesi masuk dilindungi dengan cookie sesi berlabel{" "}
                <code>HttpOnly</code> agar tidak dapat dibaca oleh skrip di
                halaman. Cookie juga menggunakan atribut <code>SameSite</code>{" "}
                dan <code>Secure</code> pada lingkungan produksi. Permintaan
                yang mengubah data dilindungi oleh pemeriksaan CSRF berbasis
                asal yang sama (same-origin).
              </p>
              <p>
                Log operasional server dibuat secara otomatis dan menyamarkan
                data sensitif seperti token, nilai cookie, dan alamat email.
                Akses ke data hanya diberikan kepada pengelola yang
                membutuhkannya untuk mengoperasikan dan mengamankan layanan.
                Kami tidak memasang pelacak iklan pihak ketiga di halaman ini.
                Seluruh lalu lintas data antara browser dan server dienkripsi
                menggunakan HTTPS.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                6. Penyimpanan, Retensi, &amp; Hak Penghapusan Data
              </h2>
              <p>
                Data akun dan riwayat tryout disimpan selama akun Anda aktif dan
                selama diperlukan untuk menyediakan layanan, termasuk agar
                riwayat dan laporan PDF tetap dapat Anda akses. Jika Anda tidak
                lagi menggunakan layanan, data akan dihapus atau dianonimkan
                sesuai kebutuhan operasional dan ketentuan yang berlaku.
              </p>
              <p>
                Anda berhak meminta salinan, koreksi, atau penghapusan akun
                beserta seluruh riwayat percobaan Anda. Cara mengajukannya
                adalah dengan menghubungi alamat email dukungan pengelola
                aplikasi yang tertera pada layar persetujuan Google OAuth.
                Sertakan alamat email akun yang ingin dihapus agar kami dapat
                memverifikasi kepemilikan akun secara aman. Permintaan akan
                diproses dalam waktu yang wajar setelah verifikasi, dan data
                yang telah dihapus tidak dapat dipulihkan.
              </p>
              <p>
                Penghapusan akun juga menghentikan penggunaan data profil Google
                Anda di TryoutCPNS. Anda dapat berhenti menggunakan layanan kapan
                saja tanpa perlu memberi alasan.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="font-editorial text-lg font-bold text-[var(--brand-navy)] sm:text-xl">
                7. Perubahan Kebijakan Privasi
              </h2>
              <p>
                Kami dapat memperbarui kebijakan ini ketika fitur, praktik data,
                atau ketentuan yang berlaku berubah. Versi terbaru selalu
                ditayangkan di halaman ini dengan tanggal "Terakhir
                diperbarui" yang baru. Untuk perubahan yang bersifat material,
                kami akan menandainya secara jelas di halaman ini.
              </p>
              <p>
                Dengan terus menggunakan TryoutCPNS setelah pembaruan
                ditayangkan, Anda dianggap menyetujui versi kebijakan yang
                berlaku. Jika Anda tidak setuju dengan perubahan tersebut,
                silakan berhenti menggunakan layanan dan ajukan penghapusan data
                melalui cara yang dijelaskan pada bagian 6.
              </p>
            </section>
          </div>

          <footer className="mt-10 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--border-default)] pt-5 text-sm text-[var(--ink-secondary)]">
            <span>Baca juga:</span>
            <Link
              to="/ketentuan"
              className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
            >
              Ketentuan Layanan
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/masuk"
              className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
            >
              Masuk
            </Link>
          </footer>
        </article>
      </main>
    </div>
  );
}
