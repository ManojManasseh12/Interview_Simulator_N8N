import { ApiError } from "@/lib/api";

/** Turn an API or network error into a user-safe message. */
export function friendlyMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status >= 500) return fallback;
    return error.message.replace(/^\d+\s*/, "");
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
