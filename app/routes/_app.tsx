import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, Info, LogIn, LogOut, User } from "lucide-react";
import type { Route } from "./+types/_app";
import { authClient } from "~/lib/auth-client";
import { requirePageViewer } from "~/lib/session.server";

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requirePageViewer(request);
  if (viewer.kind === "guest") {
    return {
      isGuest: true as const,
      user: null,
    };
  }
  return {
    isGuest: false as const,
    user: {
      id: viewer.user.id,
      name: viewer.user.name,
      email: viewer.user.email,
      image: viewer.user.image ?? null,
    },
  };
}

export default function AppShellLayout({ loaderData }: Route.ComponentProps) {
  const { isGuest, user } = loaderData;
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
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              to="/paket"
              className="text-lg font-semibold tracking-tight text-[var(--brand-primary)]"
            >
              TryoutCPNS
            </Link>

            <nav aria-label="Navigasi utama" className="flex items-center gap-1">
              <NavLink
                to="/paket"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                  }`
                }
              >
                Daftar Paket
              </NavLink>
              <NavLink
                to="/riwayat"
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                  }`
                }
              >
                Riwayat
              </NavLink>
            </nav>
          </div>

          {isGuest ? (
            <div className="flex items-center gap-2">
              <span className="hidden rounded-full bg-[var(--warn-tint)] px-2.5 py-1 text-xs font-medium text-[var(--warn-accent)] sm:inline-flex">
                Mode Tamu
              </span>
              <Link
                to="/masuk"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-hover)]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </Link>
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-[var(--border-default)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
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
                  className="flex min-h-[38px] items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <User
                    className="h-4 w-4 text-[var(--ink-secondary)]"
                    aria-hidden="true"
                  />
                  <span className="max-w-[140px] truncate">{user.name}</span>
                  <ChevronDown
                    className="h-4 w-4 text-[var(--ink-secondary)]"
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
        <div className="border-b border-[var(--warn-accent)]/25 bg-[var(--warn-tint)]/70">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-[var(--ink-primary)] sm:px-6">
            <span className="inline-flex items-center gap-1.5">
              <Info
                className="h-3.5 w-3.5 shrink-0 text-[var(--warn-accent)]"
                aria-hidden="true"
              />
              <span>
                <strong>Mode Tamu (Pratinjau 15 Soal):</strong> progres dan riwayat
                tidak disimpan. Masuk untuk paket penuh 110 soal & simpan riwayat.
              </span>
            </span>
            <Link
              to="/masuk"
              className="font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline"
            >
              Masuk Sekarang →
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
