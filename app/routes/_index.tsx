import type { Route } from "./+types/_index";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "TryoutCPNS — Simulasi SKD CPNS" },
    { name: "description", content: "Platform simulasi latihan SKD CPNS" },
  ];
}

export default function Index() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center p-6">
      <div className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center shadow-sm">
        <h1 className="text-2xl font-semibold text-[var(--ink-primary)]">
          TryoutCPNS
        </h1>
        <p className="mt-2 text-base text-[var(--ink-secondary)]">
          Simulasi latihan SKD CPNS — siap dikonfigurasi.
        </p>
      </div>
    </main>
  );
}
