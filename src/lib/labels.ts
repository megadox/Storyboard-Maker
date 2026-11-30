import type { ProviderId, RelType, Role, TemplateType } from "./types";

export const ROLE_LABEL: Record<Role, string> = {
  protagonist: "주인공",
  ally: "조력자",
  antagonist: "적대자",
  mentor: "멘토",
  traitor: "변절자",
  power: "권력자",
  love: "연인",
  other: "기타",
};

/** 역할별 노드 색 [진한색, 연한 배경, 글자색] — 목업 팔레트 */
export const ROLE_COLOR: Record<Role, { main: string; soft: string; ink: string }> = {
  protagonist: { main: "#2F55D4", soft: "#E8EDFC", ink: "#1E3A9E" },
  ally: { main: "#0F766E", soft: "#E6F4F1", ink: "#0B5A54" },
  antagonist: { main: "#C2410C", soft: "#FDEDE3", ink: "#9A3412" },
  mentor: { main: "#6D28D9", soft: "#F3EEFD", ink: "#5B21B6" },
  traitor: { main: "#5F5E66", soft: "#FFFFFF", ink: "#5F5E66" },
  power: { main: "#5F5E66", soft: "#FFFFFF", ink: "#5F5E66" },
  love: { main: "#BE185D", soft: "#FCE7F3", ink: "#9D174D" },
  other: { main: "#5F5E66", soft: "#FFFFFF", ink: "#5F5E66" },
};

export const PALETTE = ["#2F55D4", "#0F766E", "#C2410C", "#6D28D9", "#BE185D", "#A16207", "#0369A1", "#5F5E66"];

export const REL_LABEL: Record<RelType, string> = {
  family: "혈연",
  lover: "연인",
  ally: "동맹·우호",
  enemy: "적대",
  mentor: "사제·보호",
  rival: "경쟁",
  secret: "밀약·비밀",
  other: "기타",
};

export const REL_COLOR: Record<RelType, string> = {
  family: "#8A8893",
  lover: "#BE185D",
  ally: "#0F766E",
  enemy: "#C2410C",
  mentor: "#6D28D9",
  rival: "#C2410C",
  secret: "#8A8893",
  other: "#8A8893",
};

export const TEMPLATE_LABEL: Record<TemplateType, string> = {
  threeAct: "3막 구조",
  heroJourney: "영웅의 여정",
  kishotenketsu: "기승전결",
  saveTheCat: "Save the Cat",
};

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  "claude-cli": "Claude CLI",
  "codex-cli": "Codex CLI",
  "claude-api": "Claude API",
  openai: "OpenAI",
  gemini: "Gemini",
  mock: "Mock (테스트)",
};

export const PROVIDER_DESC: Record<ProviderId, string> = {
  "claude-cli": "claude -p 를 하위 프로세스로 실행. 로그인된 계정 사용, API 키 불필요.",
  "codex-cli": "codex exec 를 하위 프로세스로 실행(읽기 전용 샌드박스). 로그인된 ChatGPT 계정 사용, API 키 불필요.",
  "claude-api": "Anthropic SDK · 구조화 출력(output_config.format).",
  openai: "OpenAI SDK · Structured Outputs.",
  gemini: "Google Gen AI SDK · responseJsonSchema.",
  mock: "네트워크 없이 고정 결과를 돌려주는 테스트용 제공자.",
};

export const STEP_LABEL: Record<string, string> = {
  preprocess: "전처리",
  summarize: "청크 요약",
  extract: "요소 추출",
  relate: "관계 추론",
  structure: "구조 매핑",
  validate: "검증",
  render: "렌더링",
  regenerate: "부분 재생성",
  write: "본문 집필",
  rewrite: "구간 다시 쓰기",
  derive: "이어 만들기",
  detail: "장 세분화(씬)",
  appearance: "인물 외형",
};

// ───────── 본문 집필 (M9) ─────────
export const POV_LABEL = { auto: "자동(시점 인물 있으면 3인칭 제한)", first: "1인칭", thirdLimited: "3인칭 제한", thirdOmniscient: "3인칭 전지" } as const;
export const DIALOGUE_LABEL = { low: "적게", mid: "보통", high: "많게" } as const;
export const STALE_LABEL = { card: "장 카드", characters: "등장 인물", relations: "관계", prev: "앞 장 원고", style: "문체 설정" } as const;
export const MS_STATUS_LABEL = { empty: "미작성", draft: "초고", edited: "수정됨" } as const;
export const MS_KIND_LABEL = { write: "AI 집필", rewrite: "AI 구간 다시 쓰기", edit: "작가 편집" } as const;

export const GENRES = ["판타지 사극", "로맨스", "미스터리", "SF", "현대 드라마", "기타"];
export const LENGTHS = ["장편 (12장 이상)", "중편", "단편", "웹소설 연재"];
export const TONES = ["비장함", "경쾌함", "서정적", "어두움"];

export function shortLength(len: string) {
  return len.replace(/\s*\(.*\)/, "");
}

export function relativeTime(iso: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "방금 수정";
  if (m < 60) return `${m}분 전 수정`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전 수정`;
  const d = Math.floor(h / 24);
  if (d === 1) return "어제 수정";
  return `${d}일 전 수정`;
}

// ───────── 장 세분화 — 씬 (M12) ─────────
export const FOCUS_LABEL = { psychology: "심리", setting: "주변 서술", narrative: "서사", dialogue: "대사·관계" } as const;
export const FOCUS_SHORT = { psychology: "심리", setting: "주변", narrative: "서사", dialogue: "대사" } as const;
