import { BUTTON_CLASS } from "./question-audio-classes";

export function QuestionListenButton({
  speaking,
  onToggle,
}: {
  speaking: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={
        speaking ? "Stop reading the question aloud" : "Read the question aloud"
      }
      className={BUTTON_CLASS}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="h-3.5 w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 8h2.5L10 4.5v11L6.5 12H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
        {speaking ? (
          <path d="m13 7 4 6m0-6-4 6" />
        ) : (
          <path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a7 7 0 0 1 0 9" />
        )}
      </svg>
      {speaking ? "Stop" : "Listen"}
    </button>
  );
}
