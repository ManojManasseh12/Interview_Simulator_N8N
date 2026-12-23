import { CandidateRedirect } from "@/components/candidate-redirect";
import { HeroSection } from "@/components/home/HeroSection";
import { ProcessSection } from "@/components/home/ProcessSection";
import { ReadinessSection } from "@/components/home/ReadinessSection";
import { Breadcrumb } from "@/components/ui";
import { api, type Health } from "@/lib/api";
import { WORKSPACE_LABEL } from "@/components/home/marketing-copy";

async function loadHealth(): Promise<
  { health: Health; error: null } | { health: null; error: string }
> {
  try {
    return { health: await api.health(), error: null };
  } catch (error) {
    return {
      health: null,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export default async function Home() {
  const { health } = await loadHealth();

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <CandidateRedirect />
      <Breadcrumb items={[WORKSPACE_LABEL, "Overview"]} />
      <HeroSection />
      <ReadinessSection health={health} />
      <ProcessSection />
    </main>
  );
}
