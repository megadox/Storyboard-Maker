"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { api, del } from "@/lib/api";
import { relativeTime, shortLength } from "@/lib/labels";
import type { ProjectSummary } from "@/lib/types";
import { lineageText } from "@/components/workspace/LineageLinks";

function href(p: ProjectSummary) {
  if (p.stage === "workspace") return `/projects/${p.id}`;
  if (p.stage === "analyzed") return `/projects/${p.id}/structures`;
  return `/new?project=${p.id}`;
}

function Thumb({ p }: { p: ProjectSummary }) {
  if (p.tensions.length) {
    const max = Math.max(...p.tensions);
    return (
      <div className="flex h-[120px] items-end gap-1.5 rounded-[10px] bg-panel p-4">
        {p.tensions.map((t, i) => (
          <span key={i} className="flex-1 rounded-[3px]" style={{ height: `${Math.max(8, t * 10)}%`, background: t === max ? "#2F55D4" : "#CFCDC6" }} />
        ))}
      </div>
    );
  }
  return (
    <div className="relative h-[120px] overflow-hidden rounded-[10px] bg-accent-softer">
      <span className="absolute top-[46px] left-6 h-7 w-14 rounded-md border-2 border-[#0F766E] bg-[#E6F4F1]" />
      <span className="absolute top-[59px] left-20 h-0.5 w-[52px] bg-[#0F766E]" />
      <span className="absolute top-[46px] left-[132px] h-7 w-14 rounded-md bg-accent" />
      <span className="absolute top-[59px] left-[188px] h-0.5 w-[52px] bg-[#C2410C]" />
      <span className="absolute top-[46px] left-[240px] h-7 w-14 rounded-md border-2 border-[#C2410C] bg-[#FDEDE3]" />
    </div>
  );
}

export default function Dashboard() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((d) => setProjects(d.projects))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function remove(p: ProjectSummary) {
    if (!confirm(`“${p.title}” 프로젝트를 삭제할까요? 인물·관계·장이 모두 지워지고 되돌릴 수 없습니다.`)) return;
    await del(`/api/projects/${p.id}`);
    load();
  }

  return (
    <div className="min-h-screen">
      <Header />
      <main className="mx-auto flex max-w-[1200px] flex-col gap-7 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="m-0 text-[28px] font-bold">내 프로젝트</h1>
            <p className="mt-1 text-muted">스토리 한 줄이면 구조와 인물관계도를 만들어 드립니다.</p>
          </div>
          <Link href="/new" className="btn-primary px-5! py-3! text-[14px]! hover:text-white">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            새 프로젝트
          </Link>
        </div>
        {error && <p className="text-warn">{error}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5">
          {projects?.map((p) => (
            <div key={p.id} className="group relative">
              <Link href={href(p)} className="card flex h-full flex-col gap-3.5 rounded-[14px]! p-5 text-ink hover:border-line-strong hover:text-ink">
                <Thumb p={p} />
                <div>
                  <div className="text-[17px] font-bold">{p.title}</div>
                  <div className="text-[13px] text-muted">
                    {[shortLength(p.targetLength), p.genre, p.structureTitle ? `${p.structureTitle} ${p.chapterCount}장` : p.stage === "analyzed" ? "구조안 선택 대기" : "분석 전"].filter(Boolean).join(" · ")}
                  </div>
                  {p.lineage && (
                    <div className="mt-0.5 truncate text-[12px] text-accent-ink">
                      {lineageText(p.lineage)} · 원작 「{p.lineage.sourceTitle}」
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 text-[12px]">
                  <span className="chip">인물 {p.characterCount}</span>
                  <span className="chip">관계 {p.relationshipCount}</span>
                  {p.pendingSuggestions > 0 && <span className="chip bg-accent-soft! text-accent-ink">AI 제안 {p.pendingSuggestions}</span>}
                </div>
                <div className="text-[12px] text-muted">{relativeTime(p.updatedAt)}</div>
              </Link>
              <button type="button" onClick={() => remove(p)} className="btn-ghost absolute top-3 right-3 bg-surface/90! opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" aria-label={`${p.title} 삭제`}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
                </svg>
              </button>
            </div>
          ))}
          <Link href="/new" className="flex min-h-[280px] flex-col items-center justify-center gap-2.5 rounded-[14px] border-2 border-dashed border-line-strong p-5 text-center text-muted hover:text-muted">
            <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#5F5E66" strokeWidth="2" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span className="font-medium text-ink">아이디어 한 줄로 시작하기</span>
            <span className="text-[13px]">로그라인, 시놉시스, 초고 모두 가능</span>
          </Link>
        </div>
        {projects === null && !error && <p className="text-muted">불러오는 중…</p>}
      </main>
    </div>
  );
}
