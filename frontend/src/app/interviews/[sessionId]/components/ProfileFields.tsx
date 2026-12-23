export const INPUT_CLASS =
  "mt-2 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950";

export function ProfileFields({
  currentRole,
  setCurrentRole,
  years,
  setYears,
  skills,
  setSkills,
  bio,
  setBio,
}: {
  currentRole: string;
  setCurrentRole: (value: string) => void;
  years: string;
  setYears: (value: string) => void;
  skills: string;
  setSkills: (value: string) => void;
  bio: string;
  setBio: (value: string) => void;
}) {
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-[1.4fr_0.6fr]">
        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Current or most recent role
          </span>
          <input
            type="text"
            value={currentRole}
            onChange={(event) => setCurrentRole(event.target.value)}
            maxLength={255}
            required
            placeholder="e.g. Backend Engineer"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Years of experience
          </span>
          <input
            type="number"
            min={0}
            max={60}
            value={years}
            onChange={(event) => setYears(event.target.value)}
            placeholder="e.g. 5"
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <label className="block">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Key skills
        </span>
        <input
          type="text"
          value={skills}
          onChange={(event) => setSkills(event.target.value)}
          placeholder="Python, Postgres, API design, incident response"
          className={INPUT_CLASS}
        />
        <span className="mt-1 block text-xs text-slate-500">
          Comma-separated.
        </span>
      </label>

      <label className="block">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Short bio or CV summary
        </span>
        <textarea
          value={bio}
          onChange={(event) => setBio(event.target.value)}
          rows={5}
          maxLength={5_000}
          placeholder="What you work on, the systems you have built, and what you want to be asked about."
          className={`${INPUT_CLASS} resize-y leading-6`}
        />
      </label>
    </>
  );
}
