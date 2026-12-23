import type { CandidateProfileInput } from "@/lib/api";

export interface ProfileFormValues {
  currentRole: string;
  years: string;
  skills: string;
  bio: string;
  consent: boolean;
}

export type ProfileValidation =
  | { profile: CandidateProfileInput; error?: undefined }
  | { profile?: undefined; error: string };

/** Validate the pre-interview form in the same order the UI has always used. */
export function validateProfile(values: ProfileFormValues): ProfileValidation {
  if (!values.currentRole.trim()) {
    return { error: "Tell us your current or most recent role." };
  }
  let yearsValue: number | null = null;
  if (values.years.trim() !== "") {
    const parsed = Number(values.years);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 60) {
      return {
        error: "Years of experience must be a whole number between 0 and 60.",
      };
    }
    yearsValue = parsed;
  }
  if (!values.consent) {
    return { error: "Please confirm consent before starting the interview." };
  }
  return {
    profile: {
      current_role: values.currentRole.trim(),
      years_experience: yearsValue,
      key_skills: values.skills
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean)
        .slice(0, 30),
      bio: values.bio.trim(),
      consent: true,
    },
  };
}
