"use client";
import Link from "next/link";
import type { DerivativeRef, Lineage, ProjectBundle } from "@/lib/types";

export function lineageText(l: Lineage) {
  return l.mode === "sequel" ? "후속편" : `${l.chapterNo}장 확장`;
}

const derivText = (d: DerivativeRef) => (d.mode === "sequel" ? "후속편" : `${d.chapterNo}장 확장`);

/** 대시보드 카드와 같은 규칙: 단계에 맞는 화면으로 */
export const projectHref = (id: string, stage: DerivativeRef["stage"]) => (stage === "workspace" ? `/projects/${id}` : stage === "analyzed" ? `/projects/${id}/structures` : `/new?project=${id}`);

/** 계보 표시 (F25): 원작 링크 + 이어지는 작품 링크(최대 3개) */
export function LineageLinks({ bundle }: { bundle: ProjectBundle }) {
  const l = bundle.project.lineage;
  const ds = bundle.derivatives ?? [];
  if (!l && !ds.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
      {l && (
        <span>
          {lineageText(l)} · 원작{" "}
          {bundle.sourceExists ? <Link href={`/projects/${l.sourceProjectId}`}>「{l.sourceTitle}」</Link> : <span>「{l.sourceTitle}」(삭제됨)</span>}
        </span>
      )}
      {ds.length > 0 && (
        <span>
          이어지는 작품{" "}
          {ds.slice(0, 3).map((d, i) => (
            <span key={d.id}>
              {i > 0 && ", "}
              <Link href={projectHref(d.id, d.stage)}>「{d.title}」</Link> ({derivText(d)})
            </span>
          ))}
          {ds.length > 3 && ` 외 ${ds.length - 3}편`}
        </span>
      )}
    </span>
  );
}
