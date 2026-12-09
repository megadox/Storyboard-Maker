# 05. 웹 서빙 아키텍처 (Vercel Hobby + Supabase Free + 개인 도메인)

로컬 Storyboard Maker에서 만든 **스토리와 씬 이미지**를 개인 웹사이트에 공개하고, **관리자 페이지**에서 작품을 올리고 관리한다.
목업: `docs/mockups/public-site.html` (공개 홈 · 작품 페이지 · 관리자 3화면)

## 1. 핵심 결정

| 결정 | 내용 | 이유 |
|---|---|---|
| 공개 페이지는 정적(SSG + 온디맨드 재생성) | 홈·작품 페이지는 빌드/재생성 때만 Supabase를 읽는다 | 방문자 트래픽이 Supabase에 닿지 않음 → 무료 한도·일시정지 영향 차단 |
| 관리자 페이지는 같은 Vercel 앱의 `/admin` | 서버 렌더 + Supabase Auth 로그인, 관리자 1명만 허용 | 별도 서버 없이 무료 플랜 안에서 해결 |
| 작품 등록 = 로컬 앱의 "내보내기 번들" 업로드 | 로컬 앱이 `작품.sbpub.zip`(snapshot.json + 이미지) 생성 → 관리자 페이지에 끌어다 놓기 | 로컬 앱에 Supabase 키를 둘 필요 없음. 원고 원문·API 키는 로컬 밖으로 안 나감 |
| 이미지는 Vercel CDN에서 서빙 | 브라우저 → Supabase Storage 직접 업로드, 빌드 때 WebP로 변환해 사이트에 포함 | Supabase Free egress(5GB/월)가 가장 먼저 바닥남. Vercel Hobby는 ~100GB/월 |
| 공개 반영 = "발행" 버튼 | 관리자가 발행 → 해당 작품 페이지와 홈만 재생성(`revalidatePath`) | 전체 재빌드 없이 수 초 안에 반영 |
| 도메인 | `story.<내도메인>` CNAME → Vercel | 기존 Cloudflare 페이지와 공존 |

## 2. 구성도

```
[로컬 Storyboard Maker]
   └─ "웹 공개용 내보내기" → 작품.sbpub.zip
        (snapshot.json: 제목·로그라인·챕터·씬 요약·인물 / images/*.webp)
        ※ 원고 raw_text, AI 작업 기록, 프롬프트, 근거(evidence) 제외

[관리자 브라우저] ── https://story.<도메인>/admin
   ① 로그인 (Supabase Auth 이메일 매직링크, 허용 이메일 1개)
   ② 번들 업로드 → 브라우저에서 zip 해제·검증 → Storage에 이미지 직접 업로드
   ③ 메타 편집(표지, 태그, 순서, 공개 상태) → DB 저장
   ④ 발행 → POST /admin/api/publish → revalidatePath('/', '/w/[slug]')
        │
        ▼
[Supabase Free]
   ├─ Auth: 관리자 계정 1개 (회원가입 차단)
   ├─ Postgres: works, work_versions (RLS: 읽기=공개 작품만 / 쓰기=관리자만)
   └─ Storage: bucket `works` (쓰기=관리자만)
        │  (재생성 시에만 읽음)
        ▼
[Vercel Hobby — Next.js App Router]
   ├─ /, /w/[slug]       정적 생성 + 온디맨드 재생성, 이미지 WebP 3단계(400/800/1600)
   ├─ /admin/**          동적(서버 함수), 미들웨어에서 세션·관리자 확인
   ├─ Cron 일 1회        Supabase 가벼운 조회 → 7일 비활성 일시정지 방지
   └─ CDN → 방문자 (Supabase 직접 호출 0회)
```

## 3. 데이터 모델 (Supabase)

```sql
create table works (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,                 -- URL: /w/{slug}
  title text not null,
  logline text not null default '',
  genre text not null default '',
  tags text[] not null default '{}',
  cover_path text,
  status text not null default 'draft'
    check (status in ('draft','public','unlisted','archived')),
  sort_order int not null default 0,
  live_version int,                          -- 공개 중인 버전 (null = 미발행)
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create table work_versions (
  work_id uuid references works(id) on delete cascade,
  version int not null,
  snapshot jsonb not null,                   -- PublishedSnapshot (zod 검증 통과본)
  image_count int not null default 0,
  note text not null default '',             -- "3장 추가" 같은 변경 메모
  created_at timestamptz not null default now(),
  primary key (work_id, version)
);
create table admins (user_id uuid primary key references auth.users(id));

alter table works enable row level security;
create policy read_public on works for select
  using (status in ('public','unlisted') and live_version is not null);
create policy admin_all on works for all
  using (exists (select 1 from admins where user_id = auth.uid()));
-- work_versions, storage.objects(bucket 'works')에도 같은 패턴 적용
```

- 버전이 쌓이므로 **롤백 = live_version 을 이전 번호로 바꾸고 발행**.
- `PublishedSnapshot` 스키마는 로컬 `src/lib/schemas.ts` 가 원천. 사이트 저장소는 같은 zod 스키마를 복사해 업로드 시 검증한다.

## 4. 화면과 경로

| 경로 | 화면 | 렌더링 |
|---|---|---|
| `/` | 홈: 대표 작품 1편 크게 + 작품 목록(장르 필터) | 정적 |
| `/w/[slug]` | 작품: 표지·로그라인·시놉시스, 챕터별 씬 이미지 갤러리(캡션=씬 요약), 등장인물 카드 | 정적 |
| `/admin/login` | 이메일 매직링크 | 동적 |
| `/admin` | 작품 목록: 상태·버전·갱신일, 순서 변경, 새 작품 | 동적 |
| `/admin/w/[id]` | 작품 편집: 번들 업로드(미리보기 diff), 메타 편집, 표지 선택, 공개 상태, 버전 기록·롤백, 발행 | 동적 |

`unlisted` 는 링크로만 접근 가능(목록·sitemap 제외, `noindex`). `archived` 는 비공개.

## 5. 무료 플랜 한도와 대응

수치는 2026-12 기준이며 바뀔 수 있다. 배포 전 공식 문서로 재확인.

| 한도 | 영향 | 대응 |
|---|---|---|
| Vercel Hobby: **비상업 용도만** | 광고·유료화 시 위반 | 개인 포트폴리오 용도로만. 수익화 시 Pro 또는 Cloudflare Pages |
| Vercel 대역폭 ~100GB/월 | 대부분 이미지 | WebP + `srcset`, 갤러리 지연 로딩 |
| Vercel 이미지 최적화 월 한도 작음 | 초과 시 이미지 실패 | `next/image` 최적화 끄고, 업로드 시 브라우저에서 미리 3단계 WebP 생성 |
| Vercel 함수 실행 시간·요청 본문 크기 제한(~4.5MB) | 큰 zip을 서버로 보내면 실패 | zip은 **브라우저에서 해제**하고 이미지를 Storage에 **직접** 업로드(서명 업로드 URL) |
| Supabase: 7일 비활성 시 일시정지 | 관리자 페이지·재생성 실패 | Vercel Cron 일 1회 ping. 공개 페이지는 정적이라 영향 없음 |
| Supabase: DB 500MB, Storage 1GB, egress 5GB | 이미지 누적 | 원본 대신 1600px WebP만 보관, 해시로 중복 제거, 버전 정리 버튼 |

## 6. 보안

- 관리자 인증: Supabase Auth 매직링크, **회원가입 비활성화**, `admins` 테이블에 본인 user_id 1개만.
- `/admin/**` 은 미들웨어에서 세션 확인 + 서버 쪽에서 다시 관리자 확인(RLS가 최종 방어선).
- `SUPABASE_SERVICE_ROLE_KEY` 는 Vercel 서버 환경변수에만(브라우저 노출 금지). 재생성 API는 관리자 세션 필요.
- 업로드 번들은 zod로 검증하고, 금지 필드(`raw_text`, `evidence`, `prompt` 등)가 있으면 거부.
- 공개 페이지 응답에 관리자 정보·내부 id 노출 금지.

## 7. 구현 단위 (제안)

**로컬 앱 (이 저장소)**
1. `PublishedSnapshot` 스키마 + 변환기 `src/server/publish/snapshot.ts` — 제외 필드 단위 테스트
2. `/api/projects/:id/export-web` → `.sbpub.zip` 다운로드 + 화면의 "웹 공개용 내보내기" 버튼

**사이트 저장소 (`storyboard-site`, 신규)**
3. Next.js 앱 골격 + Supabase 스키마/RLS 마이그레이션
4. 공개 페이지 `/`, `/w/[slug]`
5. 관리자: 로그인 · 목록 · 편집/업로드 · 발행/롤백
6. Vercel 연결, 도메인, Cron, 환경변수
