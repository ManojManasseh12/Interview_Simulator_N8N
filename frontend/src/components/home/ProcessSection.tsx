import { Eyebrow } from "@/components/ui";

const STEPS = [
  {
    step: "01",
    title: "Describe the role",
    body: "Paste the brief. Cuewise turns it into weighted competencies and a strong opening question.",
  },
  {
    step: "02",
    title: "Run the conversation",
    body: "Every follow-up reacts to the last answer, so a strong candidate is pushed and a vague one is probed.",
  },
  {
    step: "03",
    title: "Review the evidence",
    body: "See scores, quoted answers and gaps per competency — then download the same report as a PDF.",
  },
];

export function ProcessSection() {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
        How it works
      </h2>
      <ol className="mt-4 grid gap-4 sm:grid-cols-3">
        {STEPS.map((item) => (
          <li
            key={item.step}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"
          >
            <Eyebrow>{item.step} / Process</Eyebrow>
            <h3 className="mt-2 font-semibold text-slate-900 dark:text-slate-100">
              {item.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {item.body}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
