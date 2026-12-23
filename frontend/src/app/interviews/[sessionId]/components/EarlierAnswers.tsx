import type { TurnLog } from "@/lib/api";
import { Eyebrow } from "@/components/ui";
import { TurnHistory } from "./TurnHistory";

export function EarlierAnswers({
  history,
  showScores,
}: {
  history: TurnLog[];
  showScores: boolean;
}) {
  if (history.length <= 1) return null;

  return (
    <section className="mt-8">
      <Eyebrow>Earlier answers</Eyebrow>
      <div className="mt-3 space-y-2">
        {history
          .slice(0, -1)
          .reverse()
          .map((turn) => (
            <TurnHistory
              key={turn.turn_number}
              turn={turn}
              showScores={showScores}
            />
          ))}
      </div>
    </section>
  );
}
