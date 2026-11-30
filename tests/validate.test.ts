import { describe, expect, it } from "vitest";
import { validateCandidates, validateExtract, validateRelationships } from "@/server/pipeline/validate";
import { mockFixture } from "@/server/ai/providers/mock";
import { ExtractOutput, RelateOutput, StructureOutput } from "@/lib/schemas";

const ex = ExtractOutput.parse(mockFixture("extract"));
const rel = RelateOutput.parse(mockFixture("relate"));
const st = StructureOutput.parse(mockFixture("structure"));

describe("validate (A12)", () => {
  const v = validateExtract(ex);
  it("별칭 중복 인물을 병합한다(오라버니 → 이건)", () => {
    expect(v.extract.characters.map((c) => c.name)).not.toContain("오라버니");
    expect(v.report.mergedCharacters).toBe(1);
    expect(v.resolve("c7")).toBe("c5");
  });
  it("사건의 인물 key가 병합 대상으로 바뀐다", () => {
    const e7 = v.extract.events.find((e) => e.key === "e7")!;
    expect(e7.characterKeys).toContain("c5");
    expect(e7.characterKeys).not.toContain("c7");
  });
  it("자기 관계·없는 인물 관계를 제거한다", () => {
    const r = validateRelationships(rel, (k) => v.resolve(k));
    expect(r.relationships.length).toBe(7);
    expect(r.dropped).toBe(2);
    expect(r.relationships.every((x) => x.sourceKey !== x.targetKey)).toBe(true);
  });
  it("중복 관계는 강도가 큰 것만 남긴다", () => {
    const r = validateRelationships(
      { relationships: [rel.relationships[0], { ...rel.relationships[0], sourceKey: "c2", targetKey: "c1", strength: 2 }] },
      (k) => v.resolve(k),
    );
    expect(r.relationships).toHaveLength(1);
    expect(r.relationships[0].strength).toBe(5);
  });
  it("후보: 추천은 정확히 1개, 긴장도 클램프, 막 인덱스 보정", () => {
    const bad = structuredClone(st.candidates);
    bad[0].chapters[0].tension = 10; // 허용 범위
    bad[1].recommended = true;
    bad[2].chapters[0].actIndex = 99;
    const r = validateCandidates(bad, v.mapKeys, (k) => v.resolve(k), new Set(v.extract.events.map((e) => e.key)), { requireRecommended: true });
    expect(r.candidates.filter((c) => c.recommended)).toHaveLength(1);
    expect(r.candidates[0].recommended).toBe(true);
    const kisho = r.candidates.find((c) => c.templateType === "kishotenketsu")!;
    expect(Math.max(...kisho.chapters.map((c) => c.actIndex))).toBeLessThanOrEqual(kisho.acts.length - 1);
  });
  it("중복 템플릿 후보 제거", () => {
    const r = validateCandidates([st.candidates[0], st.candidates[0]], v.mapKeys, (k) => v.resolve(k), new Set(), { requireRecommended: true });
    expect(r.candidates).toHaveLength(1);
    expect(r.dropped).toBe(1);
  });
});
