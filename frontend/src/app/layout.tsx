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
  title: "Adaptive Interview Simulator",
  description:
    "Create a role, run a live adaptive interview, and get a scored competency report.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
        <AuthProvider>
          <SiteHeader />
          <Suspense
            fallback={
              <main className="flex min-h-[60vh] flex-1 items-center justify-center">
                <p className="text-sm text-zinc-500">Loading…</p>
              </main>
            }
          >
            <AuthGate>{children}</AuthGate>
          </Suspense>
        </AuthProvider>
        <footer className="border-t border-zinc-200 px-6 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
          Adaptive Interview Simulator · Next.js frontend · FastAPI backend
        </footer>
      </body>
    </html>
  );
}
