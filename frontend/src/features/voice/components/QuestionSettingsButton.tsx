import { ICON_BUTTON_CLASS } from "./question-audio-classes";

export function QuestionSettingsButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label="Question audio settings"
      aria-expanded={open}
      aria-controls="question-audio-settings"
      className={ICON_BUTTON_CLASS}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="10" cy="10" r="2.6" />
        <path d="M10 3.2v1.5M10 15.3v1.5M16.8 10h-1.5M4.7 10H3.2M14.8 5.2l-1 1M6.2 13.8l-1 1M14.8 14.8l-1-1M6.2 6.2l-1-1" />
      </svg>
    </button>
  );
}
