/**
 * 프롬프트는 이 파일에만 둔다 (docs/04 §4).
 * 내용을 바꾸면 PROMPT_VERSION 을 올린다 — 캐시 해시에 포함되어 이전 캐시가 무효화된다.
 */
import type { StyleSettings, TemplateType } from "@/lib/types";
import type { WriteContext } from "../pipeline/write-context";
import { countSceneBreaks, SCENE_BREAK } from "@/lib/scene-break";
import type { DeriveContext } from "../pipeline/derive-context";

export const PROMPT_VERSION = "2026-11-26.1";

export interface StoryMeta {
  title: string;
  genre: string;
  targetLength: string;
  tone: string;
}

const SYSTEM_BASE = [
  "당신은 소설 기획을 돕는 구조 편집자입니다. 작가 대신 글을 쓰지 않고, 원문에 근거해 구조와 인물 관계를 정리하고 제안합니다.",
  "원문에 없는 인물·관계를 지어내지 마세요. 추론한 내용은 근거(evidence)에 원문의 짧은 인용을 남기고, 근거가 없으면 빈 문자열로 둡니다.",
  "출력 언어는 원문 언어를 따릅니다(기본 한국어).",
].join("\n");

export const TEMPLATE_GUIDE: Record<TemplateType, string> = {
  threeAct: "3막 구조(threeAct): 막 3개(1막 발단 25%, 2막 대립 50%, 3막 해결 25%). 비트: 촉발 사건, 1막 전환점, 중간점, 2막 반전, 클라이맥스, 결말.",
  heroJourney:
    "영웅의 여정(heroJourney): 막 3개(출발·입문·귀환). 12단계 비트: 일상 세계, 모험의 부름, 거부, 멘토, 관문 통과, 시험·동료·적, 동굴 접근, 시련, 보상, 귀환의 길, 부활, 영약을 가지고 귀환.",
  kishotenketsu: "기승전결(kishotenketsu): 막 4개(기·승·전·결, 각 25%). ‘전’에서 판이 뒤집히는 반전이 핵심.",
  saveTheCat:
    "Save the Cat(saveTheCat): 막 3개. 15비트: 오프닝 이미지, 주제 제시, 설정, 촉매, 토론, 2막 진입, B스토리, 재미와 놀이, 중간점, 다가오는 악당, 절망의 순간, 영혼의 어두운 밤, 3막 진입, 피날레, 파이널 이미지.",
};

export function chapterTarget(targetLength: string) {
  if (targetLength.startsWith("장편")) return "12장 내외";
  if (targetLength.startsWith("중편")) return "8장 내외";
  if (targetLength.startsWith("단편")) return "5장 내외";
  if (targetLength.startsWith("웹소설")) return "12회차 내외(회차 끝마다 훅)";
  return "8~12장";
}

const metaBlock = (m: StoryMeta) => `제목: ${m.title}\n장르: ${m.genre}\n분량: ${m.targetLength}\n톤: ${m.tone}`;

export function summarizePrompt(chunk: string, index: number, total: number) {
  return {
    system: SYSTEM_BASE,
    prompt: `긴 원고의 ${index + 1}/${total} 번째 부분입니다. 등장인물 이름, 인물 간 관계 변화, 핵심 사건을 빠짐없이 보존해 요약하세요(최대 1,500자).\n\n<원고>\n${chunk}\n</원고>`,
  };
}

export function extractPrompt(meta: StoryMeta, text: string) {
  return {
    system: SYSTEM_BASE,
    prompt: [
      "아래 스토리에서 등장인물, 주요 사건, 장소, 갈등을 추출하세요.",
      "- 인물 key는 c1, c2… 사건 key는 e1, e2… 로 매깁니다.",
      "- role 은 protagonist|ally|antagonist|mentor|traitor|power|love|other 중 하나입니다.",
      "- 같은 인물의 다른 호칭(예: ‘오라버니’ = 이건)은 aliases 에 넣고 인물은 하나로 둡니다.",
      "- 사건은 시간 순서대로, characterKeys 에 관련 인물 key를 넣습니다.",
      "- goal/flaw/arc 는 원문에서 드러나지 않으면 스토리 흐름에서 합리적으로 추론하되 짧게 씁니다.",
      "",
      metaBlock(meta),
      "",
      `<스토리>\n${text}\n</스토리>`,
    ].join("\n"),
  };
}

export function relatePrompt(meta: StoryMeta, text: string, characters: { key: string; name: string; role: string }[]) {
  return {
    system: SYSTEM_BASE,
    prompt: [
      "아래 인물들 사이의 관계를 추론하세요. 의미 있는 관계만 고르고, 모든 쌍을 억지로 채우지 마세요.",
      "- type: family|lover|ally|enemy|mentor|rival|secret|other",
      "- label: 관계도 엣지에 표시할 짧은 말(예: ‘동맹→연정’, ‘원수’, ‘비밀 동맹’)",
      "- strength: 1(약함)~5(강함), direction: one(한쪽 방향) | both",
      "- hidden: 독자에게 처음엔 숨겨졌다가 나중에 드러나는 관계면 true",
      "- validFrom/validTo: 관계가 시작/끝나는 장 번호를 알 수 없으면 null",
      "",
      metaBlock(meta),
      "",
      "인물:",
      ...characters.map((c) => `- ${c.key}: ${c.name} (${c.role})`),
      "",
      `<스토리>\n${text}\n</스토리>`,
    ].join("\n"),
  };
}

export function structurePrompt(
  meta: StoryMeta,
  text: string,
  characters: { key: string; name: string; role: string }[],
  events: { key: string; title: string; summary: string }[],
  templates: TemplateType[] | null,
) {
  const pick = templates?.length
    ? `다음 템플릿으로만 후보를 만드세요: ${templates.join(", ")}. recommended 는 false 로 둡니다.`
    : "장르·분량·스토리에 가장 잘 맞는 템플릿 2~3개를 고르고, 그중 정확히 하나를 recommended=true 로 표시하세요.";
  return {
    system: SYSTEM_BASE,
    prompt: [
      "추출된 사건을 서사 구조 템플릿의 비트에 배치해 장 단위 구조안을 만드세요.",
      pick,
      "",
      "템플릿 안내:",
      ...Object.values(TEMPLATE_GUIDE).map((g) => `- ${g}`),
      "",
      `- 장 수: ${chapterTarget(meta.targetLength)}. 각 장은 actIndex(0부터), 비트 이름(beat), 서사적 역할(purpose), 긴장도(tension 0~10)를 가집니다.`,
      "- 원문 사건이 없는 비트는 제안 장으로 채우고 proposed=true 로 표시합니다.",
      "- acts 의 ratio 는 분량 비율(합 100)입니다.",
      "- reason 은 이 스토리에 왜 이 구조가 맞는지(추천) 또는 어떤 경우에 고를지(비추천) 한두 문장으로 씁니다.",
      "- characterKeys/eventKeys/povKey 는 아래 key만 사용합니다.",
      "",
      metaBlock(meta),
      "",
      "인물:",
      ...characters.map((c) => `- ${c.key}: ${c.name} (${c.role})`),
      "",
      "사건(시간순):",
      ...events.map((e) => `- ${e.key}: ${e.title} — ${e.summary}`),
      "",
      `<스토리>\n${text.slice(0, 20000)}\n</스토리>`,
    ].join("\n"),
  };
}

export function regeneratePrompt(args: {
  meta: StoryMeta;
  outline: string;
  characters: string;
  targetType: "chapter" | "character";
  targets: { id: string; text: string }[];
  instruction: string;
}) {
  return {
    system: SYSTEM_BASE,
    prompt: [
      "작가가 일부 장 또는 인물에 대해 다시 제안을 요청했습니다. 1~3개의 제안을 만드세요. 작가가 채택하기 전에는 반영되지 않습니다.",
      args.targetType === "chapter"
        ? "- 기존 장을 고치려면 kind=chapter_update, targetId=해당 장 ID, chapter 에 바뀐 전체 필드. 새 장을 끼워 넣으려면 kind=chapter_add, afterChapterId=앞 장 ID."
        : "- 인물을 고치려면 kind=character_update, targetId=해당 인물 ID, character 에 바뀐 필드.",
      "- 쓰지 않는 객체 필드(chapter 또는 character)는 null 로 둡니다.",
      "- rationale 은 작가에게 보여줄 이유(예: ‘9장 반전 전에 5장에 복선을 두면 설득력이 생깁니다’).",
      "",
      metaBlock(args.meta),
      "",
      "현재 아웃라인:",
      args.outline,
      "",
      "인물:",
      args.characters,
      "",
      "요청 대상:",
      ...args.targets.map((t) => `대상 ID: ${t.id}\n${t.text}`),
      "",
      `작가의 요청: ${args.instruction || "더 나은 대안을 제안해 주세요."}`,
    ].join("\n"),
  };
}

// ───────── 본문 집필 (docs/02 §6.2~6.3) ─────────

const SYSTEM_WRITE = [
  "당신은 작가와 함께 소설 원고를 쓰는 전문 소설가입니다. 작가가 확정한 장 카드·인물·관계를 근거로, 지정된 장 하나의 본문을 씁니다.",
  "장 카드의 사건과 목적을 지키고, 인물의 목표·결핍·말투가 일관되게 드러나게 합니다. 카드와 다르게 쓸 수밖에 없었던 점은 deviations 에 적습니다.",
  "'아직 드러나지 않음' 으로 표시된 관계는 본문에서 명시하지 말고 암시만 합니다. 다음 장의 내용을 미리 쓰지 않습니다.",
  "설명하지 말고 장면으로 보여 줍니다. 요약문·해설·작가 메모를 본문에 넣지 않습니다.",
  "출력 언어는 작품 정보의 언어를 따릅니다(기본 한국어).",
].join("\n");

const POV_TEXT: Record<"first" | "thirdLimited" | "thirdOmniscient", string> = {
  first: "1인칭",
  thirdLimited: "3인칭 제한 시점",
  thirdOmniscient: "3인칭 전지적 시점",
};
const DIALOGUE_TEXT: Record<StyleSettings["dialogueRatio"], string> = { low: "적게(서술 위주)", mid: "보통", high: "많게(대화 위주)" };

function styleBlock(ctx: WriteContext, style: StyleSettings) {
  const pov = POV_TEXT[ctx.pov.resolved] + (ctx.pov.characterName && ctx.pov.resolved !== "thirdOmniscient" ? ` — 시점 인물 ${ctx.pov.characterName}` : "");
  return [
    `- 시점: ${pov}`,
    `- 시제: ${style.tense === "present" ? "현재형" : "과거형"}`,
    `- 대사 비중: ${DIALOGUE_TEXT[style.dialogueRatio]}`,
    style.styleNotes ? `- 문체 메모: ${style.styleNotes}` : "",
    style.avoid.length ? `- 쓰지 말 표현: ${style.avoid.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function storyBlocks(ctx: WriteContext, style: StyleSettings) {
  return [
    "## 문체",
    styleBlock(ctx, style),
    ...(ctx.styleSample ? ["", "## 문체 예시 (작가의 원문 앞부분 — 문체만 참고, 내용은 따라 하지 않음)", ctx.styleSample] : []),
    "",
    "## 작품 정보",
    ctx.meta,
    "",
    "## 전체 장 지도",
    ctx.map,
    "",
    "## 이 장 카드",
    ctx.card,
    "",
    "## 등장 인물",
    ctx.cast || "(지정된 등장 인물 없음 — 카드 요약에 맞춰 필요한 인물만 등장)",
    "",
    "## 이 장 시점의 관계",
    ctx.relations.length ? ctx.relations.map((r) => `- ${r.text}`).join("\n") : "(없음)",
    "",
    "## 이 장에 배정된 사건",
    ctx.events || "(없음 — 카드 요약을 따름)",
  ];
}

export interface WritePart {
  index: number; // 0부터
  total: number;
  targetChars: number;
  /** 이 장 앞 파트 본문 끝부분 + 앞 파트들 요약 */
  previousParts: { tail: string; summaries: string[] } | null;
  /** 앞 파트들에 이미 넣은 씬 구분선 수 */
  usedBreaks?: number;
}

export function writePrompt(ctx: WriteContext, style: StyleSettings, part: WritePart, instruction: string) {
  const last = part.index === part.total - 1;
  const breaksLeft = Math.max(0, ctx.sceneCount - 1 - (part.usedBreaks ?? 0));
  const partNote = part.total > 1 ? ` 이 장은 ${part.total}개 파트로 나눠 쓰며, 지금은 ${part.index + 1}번째 파트입니다.${last ? " 이번 파트에서 장을 마무리합니다." : " 이번 파트에서 장을 끝내지 말고 다음 파트로 자연스럽게 이어지게 멈춥니다."}` : "";
  const prevBlock = ctx.prev
    ? ["## 앞 장에서 이어지는 지점", `앞 장 요약: ${ctx.prev.summary}`, `앞 장 끝 상태: ${ctx.prev.endState}`, "앞 장 마지막 부분:", `<앞장끝>\n${ctx.prev.tail}\n</앞장끝>`]
    : ctx.prevMissing
      ? ["## 앞 장에서 이어지는 지점", `앞 장 원고가 아직 없습니다. 앞 장 카드 요약: ${ctx.prevCardSummary}`]
      : ["## 앞 장", "(첫 장입니다. 독자를 이야기 세계로 끌어들이는 도입으로 씁니다.)"];
  return {
    system: SYSTEM_WRITE,
    prompt: [
      "## 작업",
      `${ctx.chapterNo}장의 본문을 씁니다.${partNote}`,
      `목표 분량: 약 ${part.targetChars.toLocaleString("en-US")}자 (공백 포함). 목표의 80~120% 를 지킵니다.`,
      "",
      ...storyBlocks(ctx, style),
      "",
      ...prevBlock,
      ...(ctx.next ? ["", "## 다음 장 (방향만 참고 — 내용을 미리 쓰지 않음)", ctx.next] : []),
      ...(part.previousParts
        ? ["", "## 이 장의 앞 파트 (이어서 씀 — 반복하지 않음)", `앞 파트 요약: ${part.previousParts.summaries.join(" / ")}`, `<앞파트끝>\n${part.previousParts.tail}\n</앞파트끝>`]
        : []),
      ...(instruction ? ["", "## 작가의 지시 (우선 반영)", instruction] : []),
      "",
      "## 출력 규칙",
      "- body: 본문만 씁니다. 장 번호·제목·머리말·해설을 넣지 않습니다. 문단은 빈 줄 하나로 구분합니다.",
      ...(ctx.sceneCount > 1
        ? [
            `- 씬 구분: 이 장의 씬 ${ctx.sceneCount}개를 순서대로 쓰고, 다음 씬이 시작되는 곳마다 \`${SCENE_BREAK}\` 한 글자만 있는 문단을 넣습니다 (장 전체에 ${ctx.sceneCount - 1}개). 첫 씬 앞과 본문 끝에는 넣지 않습니다.${part.total > 1 ? " 앞 파트에서 이미 시작된 씬에는 다시 넣지 않고, 이 파트 안에서 새 씬이 시작될 때만 넣습니다(파트 첫머리에서 새 씬이 시작되면 맨 앞에 넣습니다)." + ` 이번 파트에 넣을 구분선: ${last ? "정확히" : "최대"} ${breaksLeft}개.` : ""}`,
          ]
        : []),
      last
        ? "- summary: 이 장 전체의 줄거리를 다음 장 작가가 이어 쓸 수 있게 500자 이내로 요약합니다."
        : "- summary: 이번 파트의 줄거리를 300자 이내로 요약합니다.",
      last ? "- endState: 장 끝 시점의 인물 위치·감정·미해결 사항을 300자 이내로 적습니다." : "- endState: 이번 파트 끝 시점의 상태를 300자 이내로 적습니다.",
      "- deviations: 장 카드와 달라진 점(사건 순서 변경, 인물 추가 등). 없으면 빈 배열.",
    ].join("\n"),
  };
}

export function rewritePrompt(ctx: WriteContext, style: StyleSettings, args: { before: string; segment: string; after: string; instruction: string }) {
  return {
    system: SYSTEM_WRITE,
    prompt: [
      "## 작업",
      `${ctx.chapterNo}장 원고의 일부 구간을 작가의 지시에 맞게 다시 씁니다. 구간 앞뒤 문장과 자연스럽게 이어져야 합니다.`,
      `목표 분량: 약 ${Array.from(args.segment).length.toLocaleString("en-US")}자 (지시가 분량을 바꾸라고 하면 지시를 따름).`,
      "",
      ...storyBlocks(ctx, style),
      "",
      "## 고칠 구간 앞 (바꾸지 않음)",
      `<앞>\n${args.before}\n</앞>`,
      "",
      "## 고칠 구간",
      `<구간>\n${args.segment}\n</구간>`,
      "",
      "## 고칠 구간 뒤 (바꾸지 않음)",
      `<뒤>\n${args.after}\n</뒤>`,
      "",
      "## 작가의 지시",
      args.instruction || "문장을 더 생생하게 다듬어 주세요.",
      "",
      "## 출력 규칙",
      "- body: 고칠 구간을 대체할 텍스트만 씁니다. 앞뒤 문장을 반복하지 않습니다.",
      `- 구간 안에 \`${SCENE_BREAK}\` 한 글자만 있는 문단(씬 구분선)이 있으면 같은 흐름 위치에 그대로 남깁니다. 새로 넣거나 지우지 않습니다. 이 구간의 구분선: ${countSceneBreaks(args.segment)}개.`,
      "- summary: 무엇을 어떻게 바꿨는지 한두 문장.",
      "- endState: 이 구간 끝 시점의 상태(바뀐 것이 없으면 '변화 없음').",
      "- deviations: 장 카드와 달라진 점. 없으면 빈 배열.",
    ].join("\n"),
  };
}

/** 작가 편집 후 요약 다시 만들기 */
export function resummarizePrompt(chapterNo: number, title: string, body: string) {
  return {
    system: SYSTEM_BASE,
    prompt: `소설 원고 ${chapterNo}장 「${title}」의 줄거리를 다음 장 작가가 이어 쓸 수 있게 500자 이내로 요약하세요. 인물 이름, 사건, 장 끝 상황을 보존합니다.\n\n<원고>\n${body}\n</원고>`,
  };
}

// ───────── 이어 만들기 (docs/02 §7.3~7.4) ─────────

const SYSTEM_DERIVE = [
  "당신은 작가와 함께 다음 작품을 기획하는 소설 편집자입니다. 원작의 설정·인물·관계를 근거로 새 작품의 스토리 초안(시놉시스)을 씁니다.",
  "원작의 세계관·고유명사·인물 성격과 모순되지 않게 씁니다. 새 작품에 필요한 새 인물·장소는 지어내도 되지만, 원작 인물의 이름을 바꾸거나 같은 인물을 다른 사람처럼 쓰지 않습니다.",
  "시놉시스는 이후 구조 분석의 입력이 됩니다. 시간 순서대로, 장면·사건 단위로 문단을 나누고, 인물의 동기와 갈등·전환점·결말이 드러나게 씁니다.",
  "출력 언어는 원작 정보의 언어를 따릅니다(기본 한국어).",
].join("\n");

export function derivePrompt(ctx: DeriveContext, args: { targetLength: string; title: string; instruction: string }) {
  const task =
    ctx.mode === "expand"
      ? [
          `원작의 ${ctx.chapterNo}장 「${ctx.chapter.title}」 하나를 독립된 한 작품(${args.targetLength}) 분량으로 확장합니다.`,
          "- 이 장의 사건을 여러 장면·단계로 쪼개고, 원작에서 생략된 과정·갈등·인물의 내면·주변 인물의 사정을 구체화합니다.",
          "- 새 작품의 시간 범위는 '앞 장 끝 ~ 이 장 끝'입니다. 다음 장 이후의 사건을 앞당겨 쓰지 않습니다.",
          "- 원작의 이 장에서 일어나는 핵심 사건과 결과는 바꾸지 않습니다. 그 사이를 채우고 깊게 만듭니다.",
          "- 새 작품도 그 자체로 발단·전개·위기·절정·결말을 가져야 합니다(작은 목표와 장애물, 한 번 이상의 반전).",
        ]
      : [
          `원작의 마지막 ${ctx.chapterNo}장 「${ctx.chapter.title}」 이후를 다루는 후속편(${args.targetLength})을 기획합니다.`,
          "- 원작 마지막 장의 끝 상태에서 시작합니다. 원작의 미해결 사항과 열린 결말을 이어받아 새 목표·새 갈등을 세웁니다.",
          "- 원작의 사건을 되풀이하지 않습니다. 원작의 결과(인물이 잃은 것·얻은 것·변한 관계)가 새 작품의 전제가 됩니다.",
          "- 인물은 원작에서 성장한 상태로 등장합니다. 원작의 아크를 반복하지 말고 새 아크를 줍니다.",
          "- 새 작품도 그 자체로 발단·전개·위기·절정·결말을 갖고, 독자가 원작을 몰라도 따라갈 수 있게 필요한 배경을 짧게 깔아 줍니다.",
        ];
  return {
    system: SYSTEM_DERIVE,
    prompt: [
      "## 작업",
      ...task,
      `- 새 작품 분량: ${args.targetLength} — 구조 분석 때 ${chapterTarget(args.targetLength)}으로 나눌 수 있을 만큼 사건을 충분히 담습니다.`,
      args.title ? `- 작가가 정한 제목: ${args.title} (title 에 그대로 씁니다)` : "- title: 새 작품에 어울리는 제목(가제)을 붙입니다.",
      "",
      "## 원작 정보",
      ctx.meta,
      "",
      "## 원작 장 지도",
      ctx.map,
      "",
      ctx.focus,
      "",
      "## 이어받는 인물",
      ctx.cast || "(없음)",
      "",
      `## ${ctx.chapterNo}장 시점의 관계`,
      ctx.relations || "(없음)",
      ...(args.instruction ? ["", "## 작가의 지시 (우선 반영)", args.instruction] : []),
      "",
      "## 출력 규칙",
      "- synopsis: 새 작품의 스토리 시놉시스 2,000~6,000자. 머리말·해설 없이 이야기만 씁니다. 문단은 빈 줄 하나로 구분합니다.",
      "- logline: 새 작품 한 문장 로그라인(300자 이내).",
      "- characters: 위 '이어받는 인물' 중 새 작품에서 목표·결핍·아크가 달라지는 인물만, 위 key 를 그대로 써서 새 작품 기준 goal/flaw/arc/description 을 적습니다. 없으면 빈 배열.",
    ].join("\n"),
  };
}

// ───────── 장 세분화 — 씬 (docs/02 §9.2) ─────────

const FOCUS_TEXT = { psychology: "인물 심리 묘사", setting: "주변·배경 서술", narrative: "서사(사건 연결·복선)", dialogue: "대사·관계" } as const;

export function detailPrompt(args: {
  meta: StoryMeta;
  outline: string;
  chapterNo: number;
  card: string;
  prev: string | null;
  next: string | null;
  cast: string;
  relations: string;
  manuscriptSummary: string | null;
  /** 있으면 원고 기준 세분화: 이미 쓴 본문을 장면 경계로 나눈다 (§9.7) */
  manuscript?: string | null;
  existingScenes: number;
  focus: (keyof typeof FOCUS_TEXT)[];
  sceneCount: number | null;
  change: "minimal" | "some";
  instruction: string;
}) {
  const limits =
    args.change === "minimal"
      ? "장의 비트·목적은 그대로 두고(원래 값을 그대로 적기), 장 긴장도는 ±1 안에서만 바꿉니다. 씬 긴장도는 장 긴장도 ±2 안."
      : "장의 비트·목적은 꼭 필요할 때만 조금 다듬고, 장 긴장도는 ±2 안에서만 바꿉니다. 씬 긴장도는 장 긴장도 ±3 안.";
  const ms = args.manuscript ?? null;
  return {
    system: [
      "당신은 소설 기획을 돕는 구조 편집자입니다. 장 하나를 여러 씬으로 나눠 더 디테일하게 구성합니다.",
      ...(ms ? ["이번에는 이미 쓴 원고가 기준입니다. 원고에 실제로 쓰인 내용을 장소·시간·시점이 바뀌는 곳에서 씬으로 나누고, 원고에 없는 사건은 만들지 않습니다."] : []),
      "장의 구조(사건·순서·결과)는 바꾸지 않습니다. 새 사건이나 새 인물을 지어내지 말고, 장 요약에 있는 사건을 씬 단위로 펼쳐 인물 심리·주변 서술·사건 연결을 보강합니다.",
      "출력 언어는 장 카드 언어를 따릅니다(기본 한국어).",
    ].join("\n"),
    prompt: [
      `${args.chapterNo}장을 씬으로 세분화하세요. ${args.sceneCount ? `씬은 정확히 ${args.sceneCount}개.` : "씬 수는 2~8개 중 장 내용에 맞게."}`,
      `- 보강할 요소: ${args.focus.map((f) => FOCUS_TEXT[f]).join(", ")}. 각 씬의 focus 에 그 씬이 주로 보강하는 요소를 적습니다.`,
      "- psychology / setting / narrative 에는 집필 때 쓸 구체적인 묘사 메모를 적습니다(해당 없으면 빈 문자열).",
      ms
        ? "- 씬은 원고의 순서를 그대로 따르고, 이어 붙이면 원고 전체를 빠짐없이 덮어야 합니다. summary 는 그 구간에서 실제로 일어난 일, psychology/setting/narrative 는 원고에 드러난 심리·배경·연결을 요약합니다. 씬 title 은 그 구간을 대표하는 짧은 제목."
        : "- 씬 순서를 이어 읽으면 장 요약과 같은 이야기가 되어야 하고, 첫 씬은 앞 장 끝에서, 마지막 씬은 다음 장으로 이어져야 합니다.",
      `- 변경 한도: ${limits}`,
      "- povCharacterId·characterIds 는 아래 인물 ID 중에서만 고릅니다.",
      "",
      metaBlock(args.meta),
      "",
      "장 지도:",
      args.outline,
      "",
      "대상 장:",
      args.card,
      args.manuscriptSummary && !ms ? `현재 원고 요약: ${args.manuscriptSummary}` : null,
      args.prev ? `앞 장: ${args.prev}` : null,
      args.next ? `다음 장: ${args.next}` : null,
      "",
      "등장 인물:",
      args.cast || "(지정 없음)",
      args.relations ? `\n관계:\n${args.relations}` : null,
      args.existingScenes ? `\n이 장에는 씬 ${args.existingScenes}개가 이미 있습니다. 새 구성이 그것을 대체합니다.` : null,
      "",
      ms ? `\n<원고>\n${ms}\n</원고>` : null,
      "",
      `작가의 요청: ${args.instruction || (ms ? "원고를 장면 단위로 나눠 주세요." : "장의 흐름은 유지하면서 더 풍부하게 구성해 주세요.")}`,
    ]
      .filter((l) => l !== null)
      .join("\n"),
  };
}

// ───────── 인물 외형 시트 (docs/02 §10.6b) ─────────

export function appearancePrompt(args: { meta: StoryMeta; name: string; role: string; aliases: string[]; goal: string; flaw: string; arc: string; description: string; others: string }) {
  return {
    system: [
      "You are a character designer for a novel's illustrations.",
      "From the character notes, write ONE short visual description in English that an image model can follow to draw the same person every time.",
      "Do not invent plot facts. Infer only what a reader would picture; when the notes say nothing, choose plain, believable details that fit the genre and role.",
    ].join("\n"),
    prompt: [
      "Write the appearance sheet for this character.",
      "- English, 1–3 sentences, at most 450 characters.",
      "- Cover in this order: age range, body build, face and eyes, hair color and hairstyle, signature outfit, one distinctive feature if any.",
      "- Visual facts only: no personality, no story, no names of other people, no camera or art-style words.",
      "- Make it clearly different from the other characters listed below.",
      "",
      metaBlock(args.meta),
      "",
      `Name: ${args.name}${args.aliases.length ? ` (also called ${args.aliases.join(", ")})` : ""}`,
      `Role: ${args.role}`,
      `Goal: ${args.goal || "-"} / Flaw: ${args.flaw || "-"} / Arc: ${args.arc || "-"}`,
      `Notes: ${args.description || "-"}`,
      "",
      "Other characters (keep them visually distinct):",
      args.others || "(none)",
    ].join("\n"),
  };
}
