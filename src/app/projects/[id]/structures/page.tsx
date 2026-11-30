"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Header, Steps } from "@/components/Header";
import { useRun } from "@/components/useRun";
import { api, ApiError, post } from "@/lib/api";
import { PROVIDER_LABEL, TEMPLATE_LABEL } from "@/lib/labels";
import type { ProjectBundle, ProviderId, Structure } from "@/lib/types";
import { TEMPLATES } from "@/lib/schemas";
import { chapterRanges, rangeLabel } from "@/lib/ranges";

const SHADES = ["#6D86E0", "#2F55D4", "#1E3A9E", "#4A68D8"];

function RatioBar({ s, highlight }: { s: Structure; highlight: boolean }) {
  return (
    <div aria-label="막 비율" className="flex h-7 gap-[3px] text-[12px]">
      {s.acts.map((a, i) => (
        <span
          key={a.index}
          className="flex items-center justify-center overflow-hidden whitespace-nowrap first:rounded-l last:rounded-r"
          style={{ flex: Math.max(1, a.ratio), background: highlight ? SHADES[i % SHADES.length] : ["#E3E2DC", "#CFCDC6", "#A9A6AE", "#8A8893"][i % 4], color: highlight || i >= 2 ? "#fff" : "#1B1B1F" }}
        >
          {a.name}
        </span>
      ))}
    </div>
  );
}

function ActSummary({ s }: { s: Structure }) {
  const lists = s.acts.map((a) => s.chapters.filter((c) => c.actIndex === a.index));
  const ranges = chapterRanges(lists.map((l) => l.length));
  return (
    <ul className="m-0 flex flex-col gap-1.5 pl-[18px] text-[13px]">
      {s.acts.map((a, i) => {
        const list = lists[i];
        if (!list.length) return null;
        return (
          <li key={a.index}>
            <b className="font-medium">{rangeLabel(ranges[i])}</b> {list.slice(0, 3).map((c) => c.title).join(", ")}
            {list.length > 3 ? " …" : ""}
          </li>
        );
      })}
    </ul>
  );
}

export default function StructuresPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [b, setB] = useState<ProjectBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [moreRun, setMoreRun] = useState<string | null>(null);

  const load = useCallback(() => {
    api<ProjectBundle>(`/api/projects/${id}`)
      .then(setB)
      .catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);

  const more = useRun(moreRun, () => {
    setMoreRun(null);
    load();
  });

  async function choose(s: Structure) {
    if (b?.project.selectedStructureId && !confirm("다른 구조로 바꾸면 현재 작업공간의 장 구성이 새 구조로 교체됩니다. 계속할까요?")) return;
    setChoosing(s.id);
    try {
      try {
        await post(`/api/projects/${id}/structures/${s.id}/select`);
      } catch (e) {
        // 원고가 있으면 서버가 409 로 막는다 (docs/02 §6.1) → 백업 안내 후 명시적 확인
        if (!(e instanceof ApiError && e.status === 409 && e.message.includes("원고"))) throw e;
        if (!confirm(`${e.message.split(".")[0]}.
구조를 바꾸면 이 원고들이 함께 삭제되며 되돌릴 수 없습니다. 먼저 작업공간 '원고' 탭이나 JSON 내보내기로 백업하세요.

그래도 삭제하고 구조를 바꿀까요?`)) {
          setChoosing(null);
          return;
        }
        await post(`/api/projects/${id}/structures/${s.id}/select`, { discardManuscripts: true });
      }
      router.push(`/projects/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setChoosing(null);
    }
  }

  const has = new Set(b?.structures.map((s) => s.templateType));
  const missing = TEMPLATES.find((t) => !has.has(t));
  const eventCount = b?.events.length ?? 0;
  const secs = Math.round((b?.stats.totalDurationMs ?? 0) / 1000);

  return (
    <div className="min-h-screen">
      <Header crumb={<span className="font-medium text-ink">{b?.project.title ?? "…"}</span>} right={<Steps current={2} />} />
      <main className="mx-auto flex max-w-[1280px] flex-col gap-6 px-6 py-8">
        <div>
          <h1 className="m-0 text-[24px] font-bold">구조안 {b?.structures.length ?? ""}개를 추천합니다</h1>
          <p className="mt-1 text-muted">추출된 사건 {eventCount}개를 각 구조의 비트에 배치했습니다. 하나를 고르면 작업공간이 만들어집니다.</p>
        </div>
        {error && <p className="text-warn">{error}</p>}
        {b && b.structures.length === 0 && (
          <div className="card p-6">
            아직 구조안이 없습니다.{" "}
            <Link href={`/new?project=${id}`} className="font-medium">
              스토리 입력으로 돌아가 분석하기
            </Link>
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] items-stretch gap-5">
          {b?.structures.map((s) => {
            const rec = s.recommended;
            const selected = b.project.selectedStructureId === s.id;
            return (
              <section key={s.id} className={`flex flex-col gap-4 rounded-[14px] bg-surface p-6 ${rec ? "border-2 border-accent shadow-[0_0_0_4px_#E8EDFC]" : "border border-line"}`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 text-[18px] font-bold">{s.title || TEMPLATE_LABEL[s.templateType]}</h2>
                  <div className="flex gap-1.5">
                    {selected && <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[12px] text-accent-ink">사용 중</span>}
                    {rec && <span className="rounded-full bg-accent px-2.5 py-0.5 text-[12px] text-white">추천</span>}
                  </div>
                </div>
                <RatioBar s={s} highlight={rec} />
                <ActSummary s={s} />
                <p className={`m-0 rounded-lg p-3 text-[13px] ${rec ? "bg-accent-softer" : "bg-panel"}`}>
                  <b className="font-medium">{rec ? "추천 이유" : "이럴 때"}</b> {s.reason}
                </p>
                <div className="text-[12px] text-muted">
                  {s.chapters.length}장 · AI 제안 장 {s.chapters.filter((c) => c.proposed).length}개
                </div>
                <button
                  type="button"
                  onClick={() => choose(s)}
                  disabled={!!choosing}
                  className={`mt-auto rounded-[10px] p-3 text-center font-medium ${rec ? "bg-accent text-white hover:bg-accent-ink" : "border border-line-strong text-ink hover:bg-panel"} disabled:opacity-60`}
                >
                  {choosing === s.id ? "작업공간 만드는 중…" : selected ? "이 구조로 계속" : "이 구조로 시작"}
                </button>
              </section>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
          {missing && (
            <button type="button" className="btn" disabled={!!moreRun} onClick={() => post<{ runId: string }>(`/api/projects/${id}/structures`, { template: missing }).then((r) => setMoreRun(r.runId)).catch((e) => setError(e.message))}>
              {moreRun ? `${TEMPLATE_LABEL[missing]} 생성 중…` : `다른 구조 더 보기 (${TEMPLATE_LABEL[missing]})`}
            </button>
          )}
          {more.error && <span className="text-warn">{more.error.message}</span>}
          {b && b.stats.providers.length > 0 && (
            <span>
              {b.stats.providers.map((p) => PROVIDER_LABEL[p as ProviderId] ?? p).join(", ")}로 생성 · {Math.floor(secs / 60) ? `${Math.floor(secs / 60)}분 ` : ""}
              {secs % 60}초
            </span>
          )}
          <Link href={`/new?project=${id}`} className="ml-auto">
            스토리 수정
          </Link>
        </div>
      </main>
    </div>
  );
}
