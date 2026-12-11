import { useEffect, useState } from "react";
import { redirect, useNavigate } from "react-router";
import { AlertCircle, Eye, EyeOff, Loader2, WifiOff } from "lucide-react";
import type { Route } from "./+types/masuk";
import { authClient } from "~/lib/auth-client";
import { isDevLoginEnabled } from "~/lib/auth.server";
import { sanitizeReturnTo } from "~/lib/http.server";
import { getOptionalSession } from "~/lib/session.server";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Masuk — TryoutCPNS" },
    {
      name: "description",
      content: "Masuk ke TryoutCPNS untuk menyimpan progres dan hasil latihan SKD CPNS.",
    },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const nextUrl = sanitizeReturnTo(url.searchParams.get("next"));
  const session = await getOptionalSession(request);

  if (session) {
    throw redirect(nextUrl);
  }

  return {
    nextUrl,
    expired: url.searchParams.get("expired") === "1",
    allowDevLogin: isDevLoginEnabled(),
  };
}

export default function MasukPage({ loaderData }: Route.ComponentProps) {
  const { nextUrl, expired, allowDevLogin } = loaderData;
  const navigate = useNavigate();

  const [isOnline, setIsOnline] = useState(true);
  const [googlePending, setGooglePending] = useState(false);
  const [guestPending, setGuestPending] = useState(false);
  const [devMode, setDevMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [devPending, setDevPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  async function handleGoogleSignIn() {
    if (!isOnline || googlePending) return;
    setErrorMessage(null);
    setGooglePending(true);
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: nextUrl,
      });
      if (result?.error) {
        setErrorMessage(
          result.error.message ||
            "Gagal memulai masuk dengan Google. Silakan coba lagi."
        );
        setGooglePending(false);
      }
    } catch {
      setErrorMessage(
        "Tidak dapat terhubung ke layanan autentikasi. Periksa koneksi Anda."
      );
      setGooglePending(false);
    }
  }

  async function handleDevSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline || devPending) return;
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage("Masukkan alamat email dan kata sandi terlebih dahulu.");
      return;
    }

    if (devMode === "signup" && password.length < 8) {
      setErrorMessage("Kata sandi minimal 8 karakter.");
      return;
    }

    setDevPending(true);
    try {
      const trimmedEmail = email.trim();
      const result =
        devMode === "signup"
          ? await authClient.signUp.email({
              name: name.trim() || trimmedEmail.split("@")[0] || "Peserta Uji",
              email: trimmedEmail,
              password,
              callbackURL: nextUrl,
            })
          : await authClient.signIn.email({
              email: trimmedEmail,
              password,
              callbackURL: nextUrl,
            });
      if (result?.error) {
        setErrorMessage(
          result.error.message ||
            (devMode === "signup"
              ? "Gagal mendaftar akun baru."
              : "Email atau kata sandi tidak valid.")
        );
        setDevPending(false);
        return;
      }
      navigate(nextUrl, { replace: true });
    } catch {
      setErrorMessage(
        devMode === "signup"
          ? "Gagal mendaftar. Silakan coba beberapa saat lagi."
          : "Gagal masuk. Silakan coba beberapa saat lagi."
      );
      setDevPending(false);
    }
  }

  async function handleGuestEnter() {
    if (!isOnline || isBusy) return;
    setErrorMessage(null);
    setGuestPending(true);
    try {
      const res = await fetch("/api/guest/enter", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setErrorMessage("Gagal memulai Mode Tamu. Silakan coba lagi.");
        setGuestPending(false);
        return;
      }
      navigate("/paket", { replace: true });
    } catch {
      setErrorMessage(
        "Tidak dapat terhubung ke server. Periksa koneksi internet Anda."
      );
      setGuestPending(false);
    }
  }

  const isBusy = googlePending || guestPending || devPending;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center px-4 sm:px-6">
          <span className="text-lg font-semibold tracking-tight text-[var(--brand-primary)]">
            TryoutCPNS
          </span>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <section
          aria-labelledby="masuk-heading"
          className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm sm:p-8"
        >
          <h1
            id="masuk-heading"
            className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]"
          >
            Masuk ke TryoutCPNS
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            Simpan progres, lanjutkan di perangkat lain, dan tinjau pembahasan
            kapan saja.
          </p>

          {expired && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--warn-accent)]/30 bg-[var(--warn-tint)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warn-accent)]"
                aria-hidden="true"
              />
              <span>Sesi Anda berakhir. Masuk kembali untuk melanjutkan.</span>
            </div>
          )}

          {!isOnline && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)]"
            >
              <WifiOff
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                aria-hidden="true"
              />
              <span>
                Koneksi internet terputus. Sambungkan kembali perangkat Anda
                untuk masuk.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--danger-accent)]/30 bg-[var(--danger-tint)] px-3.5 py-2.5 text-sm text-[var(--danger-accent)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={!isOnline || isBusy}
              className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {googlePending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Mengarahkan ke Google…</span>
                </>
              ) : (
                <>
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  <span>Masuk dengan Google</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleGuestEnter}
              disabled={!isOnline || isBusy}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-tint)]/50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {guestPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Membuka Mode Tamu…</span>
                </>
              ) : (
                <span>Coba sebagai Tamu (Pratinjau 15 Soal)</span>
              )}
            </button>

            <p className="text-center text-xs text-[var(--ink-secondary)]">
              Mode Tamu membatasi paket ke 15 soal pratinjau (4 TWK, 5 TIU, 6 TKP)
              tanpa menyimpan progres maupun riwayat.
            </p>
          </div>

          {allowDevLogin && (
            <div className="mt-6 border-t border-[var(--border-default)] pt-6">
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                Masuk Pengembang / Uji Otomatis
              </p>

              <form onSubmit={handleDevSubmit} className="mt-3 space-y-3.5">
                {devMode === "signup" && (
                  <div>
                    <label
                      htmlFor="dev-name"
                      className="block text-sm font-medium text-[var(--ink-primary)]"
                    >
                      Nama lengkap
                    </label>
                    <input
                      id="dev-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Budi Santoso"
                      disabled={!isOnline || isBusy}
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]/60 focus:border-[var(--brand-primary)]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="dev-email"
                    className="block text-sm font-medium text-[var(--ink-primary)]"
                  >
                    Alamat email
                  </label>
                  <input
                    id="dev-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@contoh.id"
                    disabled={!isOnline || isBusy}
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]/60 focus:border-[var(--brand-primary)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="dev-password"
                    className="block text-sm font-medium text-[var(--ink-primary)]"
                  >
                    Kata sandi
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="dev-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={
                        devMode === "signup" ? "new-password" : "current-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        devMode === "signup" ? "Minimal 8 karakter" : undefined
                      }
                      disabled={!isOnline || isBusy}
                      className="block min-h-[42px] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] py-2 pl-3 pr-10 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]/60 focus:border-[var(--brand-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? "Sembunyikan kata sandi"
                          : "Tampilkan kata sandi"
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!isOnline || isBusy}
                  className="flex min-h-[42px] w-full items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-2 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--brand-tint)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {devPending ? (
                    <span className="flex items-center gap-2">
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Memproses…</span>
                    </span>
                  ) : devMode === "signup" ? (
                    "Daftar Akun dengan Email"
                  ) : (
                    "Masuk dengan Email"
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setErrorMessage(null);
                      setDevMode((prev) =>
                        prev === "signin" ? "signup" : "signin"
                      );
                    }}
                    className="text-xs font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
                  >
                    {devMode === "signin"
                      ? "Belum punya akun lokal? Daftar akun"
                      : "Sudah punya akun lokal? Masuk dengan Email"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
