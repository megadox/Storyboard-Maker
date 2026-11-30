# Storyboard Maker — 에이전트 작업 규칙

소설 스토리를 입력하면 AI가 구조안과 인물관계도를 제안하고, 작가가 편집하는 로컬 웹앱.

## 먼저 읽을 것
- `docs/01-구현항목.md` — 무엇을 만드는가(항목 ID)
- `docs/02-기능명세서.md` — 동작과 수락 기준(AC)
- `docs/03-구현순서.md` — 마일스톤과 완료 조건
- `docs/04-하네스-프로토콜.md` — 작업 루프·게이트·DoD (원본)
- `docs/progress.md` — 현재 상태

## 명령
- `npm run dev` — 개발 서버(http://localhost:3000)
- `npm test` — vitest 단위·통합 테스트(mock 제공자, 임시 DB)
- `npm run verify` — typecheck + lint + test + build. 마일스톤 종료 전 필수
- `npm run smoke` — 서버를 띄워 핵심 HTTP 흐름을 mock으로 완주
- `npm run eval:provider -- --provider <id>` — 실제 제공자 평가. **과금/쿼터 소모: 사람 승인 후에만**

## 규칙 요약
- 계층: 화면 → `/api` → `src/server/*`. SQL은 `src/server/db.ts`·`repo/` 에만, 제공자 SDK는 `src/server/ai/providers/` 에만.
- LLM 출력 계약은 `src/lib/schemas.ts` 단일 원천. 바꾸면 `fixtures/mock/*.json`·프롬프트(`PROMPT_VERSION` 증가)·persist 매핑을 함께 고친다.
- 마이그레이션은 추가만.
- 테스트를 약화시켜 통과시키지 않는다. 실패는 그대로 보고한다.
- API 키·원고 원문을 로그/응답에 남기지 않는다.
- 커밋·푸시·데이터 삭제는 사람 확인 후.
