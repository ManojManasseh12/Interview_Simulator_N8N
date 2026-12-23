import type { TurnLog } from "@/lib/api";
import { TurnHistory } from "./TurnHistory";

export function ReportTranscript({ history }: { history: TurnLog[] }) {
  return (
    <div className="mt-5 space-y-2">
      {history.length > 0 ? (
        history.map((turn) => (
          <TurnHistory key={turn.turn_number} turn={turn} showScores />
        ))
      ) : (
        <p className="text-sm text-slate-500">No transcript recorded.</p>
      )}
    </div>
  );
}
