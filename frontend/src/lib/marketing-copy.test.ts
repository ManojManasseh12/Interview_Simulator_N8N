import { describe, expect, it } from "vitest";

import {
  HERO_ACTIONS,
  HERO_BODY,
  HERO_HEADLINE,
  HERO_POINTS,
  READINESS_TITLE,
  WORKSPACE_LABEL,
} from "@/lib/marketing-copy";

describe("overview copy", () => {
  it("leads with the benefit, not a duplicate tagline", () => {
    expect(HERO_HEADLINE).toBe("Better first-round interviews");
    expect(HERO_BODY).not.toMatch(/cuewise/i);
    expect(HERO_POINTS.length).toBeGreaterThanOrEqual(3);
  });

  it("names the workspace plainly and keeps internal services out", () => {
    expect(WORKSPACE_LABEL).toBe("Hiring workspace");
    expect(READINESS_TITLE).toBe("Workspace status");
    const copy = [
      HERO_HEADLINE,
      HERO_BODY,
      READINESS_TITLE,
      ...HERO_POINTS,
      ...Object.values(HERO_ACTIONS),
    ].join(" ");
    for (const internal of ["FastAPI", "Postgres", "n8n", "Supabase"]) {
      expect(copy).not.toContain(internal);
    }
  });
});
