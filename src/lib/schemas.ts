/**
 * LLM 출력 계약 — 단일 원천 (docs/04 §5).
 * 프롬프트, 검증, mock 픽스처가 모두 이 스키마에 맞춘다.
 * 바꾸면: fixtures/mock/*.json, PROMPT_VERSION, persist 매핑을 함께 갱신.
 */
import { z } from "zod";

export const ROLES = ["protagonist", "ally", "antagonist", "mentor", "traitor", "power", "love", "other"] as const;
export const REL_TYPES = ["family", "lover", "ally", "enemy", "mentor", "rival", "secret", "other"] as const;
export const TEMPLATES = ["threeAct", "heroJourney", "kishotenketsu", "saveTheCat"] as const;

export const RoleSchema = z.enum(ROLES);
export const RelTypeSchema = z.enum(REL_TYPES);
export const TemplateSchema = z.enum(TEMPLATES);

/** summarize: 긴 원고 청크 요약 */
export const SummarizeOutput = z.object({
  summary: z.string().describe("이 청크의 줄거리 요약(인물 이름과 핵심 사건 보존)"),
});

/** extract: 요소 추출 */
export const ExtractOutput = z.object({
  logline: z.string().describe("한 문장 로그라인"),
  characters: z
    .array(
      z.object({
        key: z.string().describe("임시 키, 예: c1"),
        name: z.string(),
        aliases: z.array(z.string()),
        role: RoleSchema,
        goal: z.string(),
        flaw: z.string(),
        arc: z.string(),
        description: z.string(),
      }),
    )
    .min(1),
  events: z.array(
    z.object({
      key: z.string().describe("임시 키, 예: e1"),
      title: z.string(),
      summary: z.string(),
      characterKeys: z.array(z.string()),
      location: z.string(),
      evidence: z.string().describe("원문에서 근거가 되는 짧은 인용"),
    }),
  ),
  locations: z.array(z.string()),
  conflicts: z.array(z.string()),
});

/** relate: 관계 추론 */
export const RelateOutput = z.object({
  relationships: z.array(
    z.object({
      sourceKey: z.string(),
      targetKey: z.string(),
      type: RelTypeSchema,
      label: z.string().describe("관계도에 표시할 짧은 라벨, 예: 동맹→연정"),
      direction: z.enum(["one", "both"]),
      strength: z.number().int().min(1).max(5),
      note: z.string(),
      evidence: z.string(),
      validFrom: z.number().int().nullable().describe("관계가 시작/드러나는 장 번호, 모르면 null"),
      validTo: z.number().int().nullable().describe("관계가 끝나는 장 번호, 지속되면 null"),
      hidden: z.boolean().describe("독자에게 처음엔 숨겨진 관계인지"),
    }),
  ),
});

export const ChapterDraft = z.object({
  actIndex: z.number().int().min(0),
  title: z.string(),
  summary: z.string(),
  purpose: z.string().describe("이 장의 서사적 역할"),
  beat: z.string().describe("구조상 비트 이름, 예: 촉발 사건, 중간점"),
  tension: z.number().min(0).max(10),
  povKey: z.string().nullable(),
  characterKeys: z.array(z.string()),
  eventKeys: z.array(z.string()),
  proposed: z.boolean().describe("원문에 없던 AI 제안 장이면 true"),
});

export const StructureCandidate = z.object({
  templateType: TemplateSchema,
  title: z.string(),
  reason: z.string(),
  recommended: z.boolean(),
  acts: z.array(z.object({ index: z.number().int().min(0), name: z.string(), ratio: z.number().min(0) })).min(1),
  chapters: z.array(ChapterDraft).min(1),
});

/** structure: 구조 매핑 */
export const StructureOutput = z.object({
  candidates: z.array(StructureCandidate).min(1).max(3),
});

/** regenerate: 부분 재생성 → 제안 */
export const RegenerateOutput = z.object({
  suggestions: z
    .array(
      z.object({
        kind: z.enum(["chapter_add", "chapter_update", "character_update"]),
        targetId: z.string().nullable().describe("수정 대상 ID(chapter_update/character_update), 추가면 null"),
        afterChapterId: z.string().nullable().describe("chapter_add일 때 이 장 뒤에 추가, 아니면 null"),
        rationale: z.string().describe("작가에게 보여줄 제안 이유 한두 문장"),
        evidence: z.string(),
        chapter: z
          .object({
            title: z.string(),
            summary: z.string(),
            purpose: z.string(),
            beat: z.string(),
            tension: z.number().min(0).max(10),
          })
          .nullable(),
        character: z
          .object({ goal: z.string(), flaw: z.string(), arc: z.string(), description: z.string() })
          .nullable(),
      }),
    )
    .min(1)
    .max(3),
});

/** write / rewrite: 장 원고 (docs/02 §6.3). 구조안의 ChapterDraft 와 다른 계약이다. */
export const ManuscriptOutput = z.object({
  body: z.string().min(200).describe("소설 본문. 문단은 빈 줄 하나로 구분"),
  summary: z.string().max(500).describe("다음 장 작가가 이어 쓰기 위한 줄거리 요약(500자 이내)"),
  endState: z.string().max(300).describe("장 끝 시점의 인물 위치·감정·미해결 사항(300자 이내)"),
  deviations: z.array(z.string().max(200)).max(10).describe("장 카드와 달라진 점. 없으면 빈 배열"),
});
/** rewrite 는 구간 대체라 짧을 수 있다 */
export const RewriteOutput = ManuscriptOutput.extend({
  body: z.string().min(1).describe("선택 구간을 대체할 문단"),
});

/** derive: 이어 만들기 초안 (docs/02 §7.4). 장 확장·후속편 공통 */
export const DeriveOutput = z.object({
  title: z.string().min(1).max(100).describe("새 작품 제목(가제)"),
  logline: z.string().max(300).describe("새 작품 한 문장 로그라인"),
  synopsis: z.string().min(800).max(12000).describe("새 작품 스토리 시놉시스. 시간 순서, 장면 단위 문단. 분석 입력이 된다"),
  characters: z
    .array(
      z.object({
        key: z.string().describe("이어받는 인물 key, 예: c1"),
        goal: z.string(),
        flaw: z.string(),
        arc: z.string(),
        description: z.string(),
      }),
    )
    .max(40)
    .describe("이어받는 인물 중 새 작품에서 목표·결핍·아크가 달라지는 인물만"),
});

/** detail: 장 세분화 — 씬 (docs/02 §9.2). 변경 한도는 서버가 강제한다 */
export const FOCUSES = ["psychology", "setting", "narrative", "dialogue"] as const;
export const DetailOutput = z.object({
  rationale: z.string().describe("작가에게 보여줄 구성 의도 한두 문장"),
  chapter: z
    .object({
      beat: z.string().describe("장 비트. 바꾸지 않으면 원래 값"),
      purpose: z.string().describe("장 목적. 바꾸지 않으면 원래 값"),
      tension: z.number().min(0).max(10),
    })
    .describe("장 자체의 미세 조정"),
  scenes: z
    .array(
      z.object({
        title: z.string().min(1).max(100),
        summary: z.string().describe("씬에서 일어나는 일 1~3문장"),
        psychology: z.string().describe("인물의 심리·감정 묘사 메모. 없으면 빈 문자열"),
        setting: z.string().describe("주변·배경·감각 묘사 메모. 없으면 빈 문자열"),
        narrative: z.string().describe("앞뒤 사건과의 연결, 복선·전환 메모. 없으면 빈 문자열"),
        focus: z.array(z.enum(FOCUSES)).min(1).max(4),
        tension: z.number().min(0).max(10),
        povCharacterId: z.string().nullable(),
        characterIds: z.array(z.string()),
      }),
    )
    .min(2)
    .max(8),
});
export type DetailOutputT = z.infer<typeof DetailOutput>;

/** appearance: 인물 외형 시트 초안 (docs/02 §10.6b) — 이미지 프롬프트용, 영문 */
export const AppearanceOutput = z.object({
  appearance: z.string().min(1).max(600).describe("English visual description: age range, build, face, eyes, hair color and style, signature outfit"),
});
export type AppearanceOutputT = z.infer<typeof AppearanceOutput>;

export type DeriveOutputT = z.infer<typeof DeriveOutput>;
export type ManuscriptOutputT = z.infer<typeof ManuscriptOutput>;
export type ExtractOutputT = z.infer<typeof ExtractOutput>;
export type RelateOutputT = z.infer<typeof RelateOutput>;
export type StructureOutputT = z.infer<typeof StructureOutput>;
export type StructureCandidateT = z.infer<typeof StructureCandidate>;
export type ChapterDraftT = z.infer<typeof ChapterDraft>;
export type RegenerateOutputT = z.infer<typeof RegenerateOutput>;
export type SummarizeOutputT = z.infer<typeof SummarizeOutput>;

export const STEP_SCHEMAS = {
  summarize: SummarizeOutput,
  extract: ExtractOutput,
  relate: RelateOutput,
  structure: StructureOutput,
  regenerate: RegenerateOutput,
  write: ManuscriptOutput,
  rewrite: RewriteOutput,
  derive: DeriveOutput,
  detail: DetailOutput,
  appearance: AppearanceOutput,
} as const;

export type LlmStep = keyof typeof STEP_SCHEMAS;

/**
 * 웹 공개용 스냅샷 (docs/05 §3) — .sbpub.zip 의 snapshot.json.
 * 사이트 저장소(Storyboard-Service/src/lib/snapshot.ts)가 같은 스키마로 검증한다. 바꾸면 양쪽을 함께 고친다.
 * 원고 원문·근거·프롬프트·AI 작업 기록은 넣지 않는다 (사이트가 해당 키를 거부).
 */
const pubImage = z.string().min(1).max(300).nullable();
export const PublishedSnapshot = z.object({
  format: z.literal("sbpub"),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  work: z.object({
    title: z.string().min(1).max(200),
    logline: z.string().max(1000),
    synopsis: z.string().max(20000),
    genre: z.string().max(50),
    lengthLabel: z.string().max(50),
    mood: z.string().max(100),
    tags: z.array(z.string().max(30)).max(20),
  }).strict(),
  chapters: z.array(z.object({
    no: z.number().int().min(1),
    title: z.string().max(200),
    summary: z.string().max(4000),
    /** 장 본문(공개 원고). 문단은 빈 줄로 구분 */
    text: z.string().max(200000).optional(),
    scenes: z.array(z.object({
      no: z.number().int().min(1),
      title: z.string().max(200),
      summary: z.string().max(2000),
      image: pubImage,
    }).strict()).max(60),
  }).strict()).max(200),
  characters: z.array(z.object({
    name: z.string().max(100),
    role: z.string().max(100),
    description: z.string().max(1000),
    image: pubImage,
  }).strict()).max(80),
}).strict();
export type PublishedSnapshotT = z.infer<typeof PublishedSnapshot>;
