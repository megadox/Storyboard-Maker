# Storyboard Maker

소설 스토리(로그라인~초고)를 넣으면 AI가 **인물·관계·사건을 추출**하고 **구조안 2~3개와 인물관계도**를 제안합니다. 작가는 구조안을 골라 작업공간에서 플롯보드·타임라인·관계도·긴장도를 직접 편집하고, 필요한 부분만 AI에게 다시 물어 제안을 채택합니다. 로컬 단일 사용자용 웹앱입니다.

## 시작하기

```bash
npm install
npm run dev        # http://localhost:3000
```

- Node 22.5+ 필요(`node:sqlite`). 데이터는 `data/storyboard.db` 에 저장됩니다.
- 기본 제공자는 **Claude CLI**(`claude -p`, 로그인된 계정 사용)입니다. 설치돼 있지 않으면 **설정** 화면에서 Claude API / OpenAI / Gemini 키를 넣거나 **Mock(테스트)** 을 고르세요.
- API 키는 설정 화면에서 저장하면 `.env.local` 에만 기록되고, 화면·로그에는 마스킹 값만 나옵니다.
- 네트워크 없이 둘러보려면: `STORYBOARD_FORCE_PROVIDER=mock npm run dev`

## 화면

| 경로 | 화면 |
| --- | --- |
| `/` | 대시보드: 프로젝트 카드, 단계·긴장도 미리보기 |
| `/new` | 스토리 입력·파일 불러오기(.txt/.docx)·분석 진행(SSE) |
| `/projects/:id/structures` | 구조안 비교·선택, 다른 구조 더 보기 |
| `/projects/:id?view=plot\|timeline\|graph\|tension` | 작업공간: 플롯보드(드래그), 등장 타임라인, 인물관계도(React Flow), 긴장도 곡선 + 오른쪽 상세 편집·AI 제안·일관성 경고·내보내기 |
| `/projects/:id?view=manuscript` | 원고: 장별 본문 AI 집필(전체/장별, 진행·중단), 본문 편집(자동 저장), 버전 비교·지정, 구간 다시 쓰기, 문체 설정, 원고 내보내기(md/txt) |
| `/settings` | 기본/단계별 제공자, 모델, API 키, CLI 옵션 |

## 명령

| 명령 | 내용 |
| --- | --- |
| `npm test` | vitest (mock 제공자, 임시 DB) |
| `npm run verify` | typecheck + lint + test + build — 마일스톤 종료 전 필수 |
| `npm run smoke` | 서버를 mock·임시 DB로 띄워 생성→분석→선택→편집→재제안→내보내기→본문 집필·원고 편집 완주 (`next dev` 가 이미 떠 있으면 `npm run build` 후 `-- --start`) |
| `npm run eval:provider -- --provider <id> --yes` | 실제 제공자로 샘플 원고 평가. **과금/쿼터 소모, 사람 승인 후** |
| `npm run eval:provider -- --step write --provider <id> --yes [--chars 3000]` | 집필 평가: 분석은 mock, write 단계만 실제 제공자로 2개 장. **과금/쿼터 소모, 사람 승인 후** |

## 문서

- [docs/01-구현항목.md](docs/01-구현항목.md) — 구현 항목·기술 결정
- [docs/02-기능명세서.md](docs/02-기능명세서.md) — 동작·수락 기준
- [docs/03-구현순서.md](docs/03-구현순서.md) — 마일스톤
- [docs/04-하네스-프로토콜.md](docs/04-하네스-프로토콜.md) — 작업 루프·게이트·DoD
- [docs/progress.md](docs/progress.md) — 현재 상태

## 구조

```
src/app/            화면 + /api 라우트
src/components/     공통·작업공간 컴포넌트
src/lib/            스키마(LLM 출력 계약 단일 원천), 타입, 라벨, 일관성 검사, 내보내기
src/server/         db·마이그레이션·repo, ai(제공자 어댑터·callStructured·프롬프트), pipeline
fixtures/           mock 응답, 샘플 원고
tests/  scripts/    단위·통합 테스트, smoke·eval
```
