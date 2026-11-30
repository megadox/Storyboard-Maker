"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useRun } from "@/components/useRun";
import { post } from "@/lib/api";
import { LENGTHS } from "@/lib/labels";
import type { DeriveMode, ProjectBundle } from "@/lib/types";

/** 이어받을 인물·관계 수 미리 보기 (서버 규칙 docs/02 §7.2 와 같음) */
function carriedCounts(b: ProjectBundle, mode: DeriveMode, chapterId: string | null) {
  const idx = mode === "sequel" ? b.chapters.length - 1 : b.chapters.findIndex((c) => c.id === chapterId);
  const ch = b.chapters[idx];
  if (!ch) return { k: 0, characters: 0, relationships: 0, chapter: null };
  const k = idx + 1;
  const cast = new Set([...(ch.povCharacterId ? [ch.povCharacterId] : []), ...ch.characterIds].filter((id) => b.characters.some((c) => c.id === id)));
  const ids = mode === "sequel" || cast.size === 0 ? new Set(b.characters.map((c) => c.id)) : cast;
  const valid = (r: ProjectBundle["relationships"][number]) => (r.validFrom == null || r.validFrom <= k) && (r.validTo == null || k <= r.validTo);
  const secret = (r: ProjectBundle["relationships"][number]) => r.hidden && (r.validFrom == null || r.validFrom > k);
  const relationships = b.relationships.filter((r) => ids.has(r.sourceId) && ids.has(r.targetId) && (valid(r) || secret(r))).length;
  return { k, characters: ids.size, relationships, chapter: ch };
}

/** 장 확장(F23) / 후속편(F24) 대화상자. 완료되면 새 프로젝트의 스토리 입력 화면으로 이동한다. */
export function DeriveDialog({ bundle, mode, chapterId, onClose }: { bundle: ProjectBundle; mode: DeriveMode; chapterId: string | null; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [length, setLength] = useState(bundle.project.targetLength || LENGTHS[0]);
  const [instruction, setInstruction] = useState("");
  const [runId, setRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = carriedCounts(bundle, mode, chapterId);
  const run = useRun(runId, (d) => {
    if (typeof d.newProjectId === "string") router.push(`/new?project=${d.newProjectId}`);
  });
  // 완료 후에도 이동할 때까지 잠가 둔다
  const running = !!runId && !run.error;

  useEffect(() => {
    if (run.error) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 실패한 실행 정리
      setError(run.error.message);
      setRunId(null);
    }
  }, [run.error]);

  const lengths = LENGTHS.includes(length) ? LENGTHS : [length, ...LENGTHS];
  const heading = mode === "expand" ? "이 장을 새 작품으로 확장" : "후속편 만들기";
  const basis =
    mode === "expand"
      ? `${info.k}장 「${info.chapter?.title ?? ""}」을(를) 한 작품 분량으로 늘립니다. 앞 장 끝부터 이 장 끝까지를 여러 장면으로 나누고, 생략된 과정과 인물의 내면을 채웁니다.`
      : `마지막 ${info.k}장 「${info.chapter?.title ?? ""}」 이후에서 이어지는 다음 작품을 기획합니다.`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ runId: string }>(`/api/projects/${bundle.project.id}/derive`, { mode, chapterId, title: title.trim() || undefined, targetLength: length, instruction: instruction.trim() });
      setRunId(r.runId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="derive-title" onKeyDown={(e) => e.key === "Escape" && !running && onClose()}>
      <form className="card flex max-h-[90vh] w-full max-w-[520px] flex-col gap-4 overflow-y-auto p-6 shadow-xl" onSubmit={submit}>
        <h2 id="derive-title" className="m-0 text-[18px] font-bold">
          {heading}
        </h2>
        <p className="m-0 text-[13px]">{basis}</p>
        <p className="m-0 rounded-lg bg-panel px-3 py-2 text-[13px] text-muted">
          새 프로젝트로 만들어집니다. 원작 「{bundle.project.title}」은 바뀌지 않습니다. 인물 {info.characters}명 · 관계 {info.relationships}개와 문체 설정을 이어받고, AI가 쓴 스토리 초안을 먼저 확인한 뒤 분석을 시작합니다.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="derive-name" className="font-medium">
            제목 (선택)
          </label>
          <input id="derive-name" className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="비워 두면 AI가 제안합니다" disabled={running} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="derive-length" className="font-medium">
            분량
          </label>
          <select id="derive-length" className="input" value={length} onChange={(e) => setLength(e.target.value)} disabled={running}>
            {lengths.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="derive-instr" className="font-medium">
            방향 (선택)
          </label>
          <textarea
            id="derive-instr"
            rows={3}
            className="input resize-y"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            maxLength={1000}
            disabled={running}
            placeholder={mode === "expand" ? "예: 이 장의 위기를 버틴 사흘을 중심으로, 조연의 시점도 넣어 줘" : "예: 결말에 남은 수수께끼가 중심, 새 적대 세력 등장"}
          />
        </div>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-warn">
            {error}
          </p>
        )}
        {running && (
          <p role="status" className="m-0 text-[13px] text-muted">
            AI가 새 작품 초안을 쓰는 중… {run.steps.derive?.detail ?? ""}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={running}>
            취소
          </button>
          <button type="submit" className="btn-primary" disabled={busy || running || !info.chapter}>
            {running ? "만드는 중…" : "초안 만들기"}
          </button>
        </div>
      </form>
    </div>
  );
}
