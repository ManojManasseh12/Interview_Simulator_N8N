import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";

import { AuthGate } from "@/components/auth-gate";
import { AuthProvider } from "@/components/auth-provider";
import { SiteHeader } from "@/components/site-header";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Cuewise — Interviews that listen",
  description:
    "Cuewise is an adaptive interview simulator: create a role, run a live interview, and get a scored competency report.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1b] dark:text-slate-100">
        <Suspense
          fallback={
            <main className="flex min-h-[60vh] flex-1 items-center justify-center">
              <p className="text-sm text-slate-500">Loading…</p>
            </main>
          }
        >
          <AuthProvider>
            <SiteHeader />
            <AuthGate>{children}</AuthGate>
          </AuthProvider>
        </Suspense>
        <footer className="mt-auto border-t border-slate-200/80 dark:border-slate-800">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-6 py-5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 sm:flex-row dark:text-slate-500">
            <span>Cuewise — Interviews that listen</span>
            <span>Private &amp; secure by design</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
