"use client";

import { Suspense } from "react";

import { NewInterviewForm } from "./components/NewInterviewForm";

export default function NewInterviewPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12">
          <p className="text-sm text-slate-500">Loading interview brief…</p>
        </main>
      }
    >
      <NewInterviewForm />
    </Suspense>
  );
}
