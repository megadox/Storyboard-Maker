import { describe, expect, it } from "vitest";
import { STEP_SCHEMAS } from "@/lib/schemas";
import { mockFixture } from "@/server/ai/providers/mock";

describe("mock 픽스처는 스키마를 통과한다 (docs/04 §5)", () => {
  for (const step of Object.keys(STEP_SCHEMAS) as (keyof typeof STEP_SCHEMAS)[]) {
    it(step, () => {
      const r = STEP_SCHEMAS[step].safeParse(mockFixture(step));
      expect(r.success, r.success ? "" : JSON.stringify(r.error.issues.slice(0, 3))).toBe(true);
    });
  }
});
