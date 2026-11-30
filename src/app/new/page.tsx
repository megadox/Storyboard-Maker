"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Header, Steps } from "@/components/Header";
import { AnalysisProgress } from "@/components/AnalysisProgress";
import { useRun } from "@/components/useRun";
import { api, ApiError, patch, post } from "@/lib/api";
import { GENRES, LENGTHS, PROVIDER_LABEL, TONES } from "@/lib/labels";
import type { Lineage, Project, ProjectBundle, ProviderId, Settings } from "@/lib/types";
import { PROVIDER_IDS } from "@/lib/types";

const MAX = 200_000;

interface Health {
  providers: { id: ProviderId; ok: boolean; detail: string }[];
}

function StoryInput() {
  const router = useRouter();
  const sp = useSearchParams();
  const projectId = sp.get("project");
  const jobId = sp.get("job");

  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [genre, setGenre] = useState(GENRES[0]);
  const [length, setLength] = useState(LENGTHS[0]);
  const [tone, setTone] = useState(TONES[0]);
  const [provider, setProvider] = useState<ProviderId | "">("");
  const [model, setModel] = useState("");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!projectId);
  /** 이어 만들기로 생긴 초안이면 안내 (F25) */
  const [lineage, setLineage] = useState<{ l: Lineage; characters: number; exists: boolean; analyzed: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useRun(jobId, () => {
    if (projectId) setTimeout(() => router.push(`/projects/${projectId}/structures`), 700);
  });

  useEffect(() => {
    api<{ settings: Settings }>("/api/settings").then((d) => setSettings(d.settings)).catch(() => {});
    api<Health>("/api/providers/health").then(setHealth).catch(() => {});
  }, []);

  useEffect(() => {
    if (!projectId) return;
    api<ProjectBundle>(`/api/projects/${projectId}`)
      .then((b) => {
        setTitle(b.project.title);
        setStory(b.story?.rawText ?? "");
        if (b.project.genre) setGenre(b.project.genre);
        if (b.project.targetLength) setLength(b.project.targetLength);
        if (b.project.tone) setTone(b.project.tone);
        setProvider(b.project.providerOverride?.provider ?? "");
        setModel(b.project.providerOverride?.model ?? "");
        setLineage(b.project.lineage ? { l: b.project.lineage, characters: b.characters.length, exists: b.sourceExists, analyzed: b.structures.length > 0 } : null);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [projectId]);

  const effective: ProviderId = (provider || settings?.defaultProvider || "claude-cli") as ProviderId;
  const h = health?.providers.find((p) => p.id === effective);
  const running = !!jobId && !run.done && !run.error;
  const canSubmit = title.trim().length > 0 && story.trim().length > 0 && story.length <= MAX && !busy && !running && loaded;

  async function onFile(f: File) {
    if (story.trim() && !confirm("현재 입력한 스토리를 파일 내용으로 바꿀까요?")) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      const d = await api<{ text: string; name: string }>("/api/upload", { method: "POST", body: fd });
      setStory(d.text);
      if (!title.trim()) setTitle(d.name.replace(/\.(txt|docx|md)$/i, ""));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const providerOverride = provider ? { provider, model: model || undefined } : null;
      const meta = { title: title.trim(), genre, targetLength: length, tone, providerOverride };
      let id = projectId;
      if (id) {
        const b = await api<ProjectBundle>(`/api/projects/${id}`);
        if (b.project.selectedStructureId && !confirm("이미 작업공간이 있는 프로젝트입니다. 다시 분석하면 AI가 만든 인물·관계·장이 새 결과로 바뀝니다(직접 만든 인물은 유지). 계속할까요?")) {
          setBusy(false);
          return;
        }
        await patch(`/api/projects/${id}`, { ...meta, rawText: story });
      } else {
        const r = await post<{ project: Project }>("/api/projects", { ...meta, rawText: story });
        id = r.project.id;
      }
      let runId: string;
      try {
        runId = (await post<{ runId: string }>(`/api/projects/${id}/analyze`)).runId;
      } catch (e) {
        // 재분석은 장을 모두 지운다 → 원고가 있으면 서버가 409 로 막는다 (docs/02 §6.1)
        if (!(e instanceof ApiError && e.status === 409 && e.message.includes("원고"))) throw e;
        if (!confirm(`${e.message.split(".")[0]}.
다시 분석하면 장이 새로 만들어지면서 이 원고들이 삭제되며 되돌릴 수 없습니다. 먼저 작업공간에서 JSON 내보내기로 백업하세요.

그래도 삭제하고 다시 분석할까요?`)) {
          setBusy(false);
          return;
        }
        runId = (await post<{ runId: string }>(`/api/projects/${id}/analyze`, { discardManuscripts: true })).runId;
      }
      router.replace(`/new?project=${id}&job=${runId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <Header crumb={<span className="font-medium text-ink">{projectId ? title || "프로젝트" : "새 프로젝트"}</span>} right={<Steps current={1} />} />
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-start gap-6 px-6 py-8">
        <form onSubmit={submit} className="card flex min-w-0 flex-[999_1_560px] flex-col gap-5 rounded-[14px]! p-7">
          <div>
            <h1 className="m-0 text-[24px] font-bold">어떤 이야기를 쓰고 싶나요?</h1>
            <p className="mt-1 text-muted">한 줄 로그라인부터 초고 전체까지 붙여 넣을 수 있습니다.</p>
          </div>
          {lineage && !lineage.analyzed && (
            <div role="note" className="rounded-lg border border-accent-soft bg-accent-softer px-4 py-3 text-[13px]">
              {lineage.exists ? <Link href={`/projects/${lineage.l.sourceProjectId}`}>「{lineage.l.sourceTitle}」</Link> : <>「{lineage.l.sourceTitle}」</>}
              {lineage.l.mode === "sequel" ? "의 후속편 초안입니다" : ` ${lineage.l.chapterNo}장 「${lineage.l.chapterTitle}」을(를) 확장한 초안입니다`} — 인물 {lineage.characters}명을 이어받았습니다. 아래 스토리 초안을 고친 뒤 분석을 시작하세요.
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="title" className="font-medium">
              제목 (가제)
            </label>
            <input id="title" className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="예: 몰락한 왕가의 공주" />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="story" className="font-medium">
                스토리
              </label>
              <span className={`text-[12px] ${story.length > MAX ? "text-warn" : "text-muted"}`}>
                {story.length.toLocaleString()}자 · 최대 {MAX.toLocaleString()}자
              </span>
            </div>
            <textarea
              id="story"
              rows={10}
              className="input resize-y leading-[1.7]"
              value={story}
              onChange={(e) => setStory(e.target.value)}
              placeholder="예: 몰락한 왕가의 막내 공주가 적국 장수와 손잡고 복수한다."
            />
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                파일 불러오기 (.txt, .docx)
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.docx,.md"
                className="hidden"
                aria-label="스토리 파일 선택"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
            {(
              [
                ["genre", "장르", genre, setGenre, GENRES],
                ["length", "분량", length, setLength, LENGTHS],
                ["tone", "톤", tone, setTone, TONES],
              ] as const
            ).map(([id, label, value, set, opts]) => (
              <div key={id} className="flex flex-col gap-1.5">
                <label htmlFor={id} className="font-medium">
                  {label}
                </label>
                <select id={id} className="input" value={value} onChange={(e) => set(e.target.value)}>
                  {opts.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <fieldset className="m-0 flex flex-wrap items-end gap-4 rounded-[10px] border border-line p-4">
            <legend className="px-1.5 font-medium">AI 모델</legend>
            <div className="flex flex-[1_1_200px] flex-col gap-1.5">
              <label htmlFor="provider" className="label">
                제공자
              </label>
              <select id="provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value as ProviderId | "")}>
                <option value="">기본값 ({PROVIDER_LABEL[settings?.defaultProvider ?? "claude-cli"]})</option>
                {PROVIDER_IDS.map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_LABEL[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-[1_1_200px] flex-col gap-1.5">
              <label htmlFor="model" className="label">
                모델
              </label>
              <input id="model" className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder={`기본 모델 (${settings?.models[effective] || "제공자 설정"})`} disabled={!provider} />
            </div>
            <span className={`flex items-center gap-1.5 pb-2.5 text-[13px] ${h?.ok ? "text-ok" : "text-warn"}`}>
              <span className="h-2 w-2 rounded-full" style={{ background: !h ? "#CFCDC6" : h.ok ? "#15803D" : "#C2410C" }} />
              {!h ? "확인 중" : h.detail}
            </span>
          </fieldset>

          {error && (
            <p className="m-0 text-[13px] text-warn" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            <Link href="/" className="rounded-[10px] px-4.5 py-3 text-muted">
              취소
            </Link>
            {run.done && projectId ? (
              <Link href={`/projects/${projectId}/structures`} className="btn-primary rounded-[10px]! px-5.5! py-3! text-[14px]! hover:text-white">
                구조안 보기
              </Link>
            ) : (
              <button type="submit" className="btn-primary rounded-[10px]! px-5.5! py-3! text-[14px]!" disabled={!canSubmit}>
                {running || busy ? "분석 중…" : run.error ? "다시 분석" : projectId && jobId ? "다시 분석" : "분석 시작"}
              </button>
            )}
          </div>
        </form>
        <AnalysisProgress run={run} active={!!jobId} />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <StoryInput />
    </Suspense>
  );
}
