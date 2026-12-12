import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, Info, LogIn, LogOut } from "lucide-react";
import type { Route } from "./+types/_app";
import { authClient } from "~/lib/auth-client";
import { isAdminUser, requirePageViewer } from "~/lib/session.server";

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requirePageViewer(request);
  if (viewer.kind === "guest") {
    return {
      isGuest: true as const,
      isAdmin: false,
      user: null,
    };
  }
  return {
    isGuest: false as const,
    isAdmin: isAdminUser(viewer.user.email),
    user: {
      id: viewer.user.id,
      name: viewer.user.name,
      email: viewer.user.email,
      image: viewer.user.image ?? null,
    },
  };
}

export default function AppShellLayout({ loaderData }: Route.ComponentProps) {
  const { isGuest, isAdmin, user } = loaderData;
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (isGuest) {
        await fetch("/api/guest/exit", {
          method: "POST",
          credentials: "same-origin",
        });
        sessionStorage.removeItem("tryoutcpns:guest:session");
      } else {
        await authClient.signOut();
      }
    } finally {
      navigate("/masuk", { replace: true });
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="sticky top-0 z-30 bg-[var(--brand-navy)] text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:h-14 sm:flex-nowrap sm:py-0 sm:px-6">
          <div className="flex items-center gap-4 lg:gap-8">
            <Link
              to="/paket"
              className="font-editorial text-lg font-bold text-white"
            >
              TryoutCPNS
            </Link>

            <nav aria-label="Navigasi utama" className="flex items-center gap-4">
              <NavLink
                to="/paket"
                className={({ isActive }) =>
                  `relative py-1 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[2.5px] after:bg-[var(--accent-coral)] ${
                    isActive
                      ? "text-white"
                      : "text-[var(--brand-navy-ink)] hover:text-white after:content-none"
                  }`
                }
              >
                Daftar Paket
              </NavLink>
              <NavLink
                to="/riwayat"
                className={({ isActive }) =>
                  `relative py-1 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[2.5px] after:bg-[var(--accent-coral)] ${
                    isActive
                      ? "text-white"
                      : "text-[var(--brand-navy-ink)] hover:text-white after:content-none"
                  }`
                }
              >
                Riwayat
              </NavLink>
              {isAdmin && (
                <NavLink
                  to="/admin/paket"
                  className={({ isActive }) =>
                    `relative py-1 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[2.5px] after:bg-[var(--accent-coral)] ${
                      isActive
                        ? "text-white"
                        : "text-[var(--brand-navy-ink)] hover:text-white after:content-none"
                    }`
                  }
                >
                  Bank Soal
                </NavLink>
              )}
            </nav>
          </div>

          {isGuest ? (
            <div className="flex items-center gap-2">
              <span className="hidden rounded-[4px] border border-[var(--brand-navy-chip-border)] bg-[var(--brand-navy-chip)] px-2 py-1 text-xs font-medium text-white sm:inline-flex">
                Tamu
              </span>
              <Link
                to="/masuk"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-[var(--brand-navy)] transition hover:bg-[var(--brand-navy-ink)]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </Link>
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="inline-flex min-h-[38px] items-center rounded-md border border-[var(--brand-navy-chip-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--brand-navy-ink)] transition hover:text-white disabled:opacity-60"
              >
                Keluar Tamu
              </button>
            </div>
          ) : (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="Menu akun"
                  className="flex min-h-[38px] items-center gap-2 rounded-md border border-[var(--brand-navy-chip-border)] bg-[var(--brand-navy-chip)] px-2 py-1 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-navy-hover)]"
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] bg-[var(--brand-navy-ink)] text-xs font-bold text-[var(--brand-navy)]"
                    aria-hidden="true"
                  >
                    {user.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[140px] truncate sm:block">
                    {user.name}
                  </span>
                  <ChevronDown
                    className="h-4 w-4 text-[var(--brand-navy-ink)]"
                    aria-hidden="true"
                  />
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 min-w-[220px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 shadow-md"
                >
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-medium text-[var(--ink-primary)]">
                      {user.name}
                    </p>
                    <p className="truncate text-xs text-[var(--ink-secondary)]">
                      {user.email}
                    </p>
                  </div>

                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-default)]" />

                  <DropdownMenu.Item
                    disabled={signingOut}
                    onSelect={handleSignOut}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-[var(--danger-accent)] outline-none transition-colors data-[highlighted]:bg-[var(--danger-tint)] data-[disabled]:opacity-60"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{signingOut ? "Keluar…" : "Keluar"}</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>
      </header>

      {isGuest && (
        <div className="border-b border-[var(--flag-accent)]/30 bg-[var(--flag-tint)]">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
            <span className="inline-flex items-center gap-1.5 text-[var(--flag-accent)]">
              <Info
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                Mode Tamu: pratinjau 15 soal. Progres dan riwayat tidak disimpan
                setelah halaman ditutup.
              </span>
            </span>
            <Link
              to="/masuk"
              className="inline-flex min-h-[36px] items-center rounded-md bg-[var(--accent-terracotta)] px-3 py-1.5 font-semibold text-white transition hover:bg-[var(--flag-accent)]"
            >
              Masuk untuk 110 soal
            </Link>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
