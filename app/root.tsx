import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import type { Route } from "./+types/root";

import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "katex/dist/katex.min.css";
import "./app.css";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "Terjadi kesalahan";
  let details = "Maaf, terjadi gangguan yang tidak terduga. Silakan muat ulang halaman.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "Halaman tidak ditemukan" : `Kesalahan ${error.status}`;
    details =
      error.status === 404
        ? "Halaman yang Anda cari tidak tersedia."
        : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center p-6 text-center">
      <div className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-[var(--ink-primary)]">{message}</h1>
        <p className="mt-2 text-sm text-[var(--ink-secondary)]">{details}</p>
        {stack && (
          <pre className="mt-4 overflow-x-auto rounded-lg bg-[var(--bg-subtle)] p-4 text-left text-xs text-[var(--ink-primary)]">
            <code>{stack}</code>
          </pre>
        )}
      </div>
    </main>
  );
}
