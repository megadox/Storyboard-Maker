"use client";
/** 생성 이미지 크게 보기 (docs/02 §10.5): 화면 가득, ←/→ 로 후보 넘기기, Esc·바깥 클릭으로 닫기 */
import { useEffect, useState } from "react";

export interface ViewerImage {
  id: string;
  label?: string;
}

export function ImageViewer({ images, start = 0, onClose, actions }: { images: ViewerImage[]; start?: number; onClose: () => void; actions?: (img: ViewerImage) => React.ReactNode }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), images.length - 1));
  const n = images.length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && n > 1) setI((x) => (x + 1) % n);
      else if (e.key === "ArrowLeft" && n > 1) setI((x) => (x - 1 + n) % n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n, onClose]);
  const img = images[i];
  if (!img) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="이미지 크게 보기" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), onClose())}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 API 가 주는 생성 이미지 */}
      <img src={`/api/media/${img.id}/file`} alt={img.label ?? ""} className="block max-h-[82vh] max-w-full rounded object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
      <div className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-white" onClick={(e) => e.stopPropagation()}>
        {n > 1 && (
          <button type="button" className="btn px-2.5! py-1!" aria-label="이전 이미지" onClick={() => setI((x) => (x - 1 + n) % n)}>
            ←
          </button>
        )}
        <span>
          {img.label}
          {n > 1 ? ` (${i + 1}/${n})` : ""}
        </span>
        {n > 1 && (
          <button type="button" className="btn px-2.5! py-1!" aria-label="다음 이미지" onClick={() => setI((x) => (x + 1) % n)}>
            →
          </button>
        )}
        {actions?.(img)}
        <a href={`/api/media/${img.id}/file`} target="_blank" rel="noreferrer" className="btn px-2.5! py-1!">
          새 탭
        </a>
        <button type="button" className="btn px-2.5! py-1!" onClick={onClose} autoFocus>
          닫기
        </button>
      </div>
    </div>
  );
}

/** 썸네일 — 누르면 크게 보기. 카드·행 클릭(선택·끌기)으로 번지지 않는다 */
export function ZoomThumb({ id, label, className }: { id: string; label: string; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="크게 보기"
        aria-label={`${label} 크게 보기`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => (e.stopPropagation(), setOpen(true))}
        className="block shrink-0 cursor-zoom-in rounded border-0 bg-transparent p-0"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 API 가 주는 생성 이미지 */}
        <img src={`/api/media/${id}/file`} alt={label} loading="lazy" className={className} />
      </button>
      {open && <ImageViewer images={[{ id, label }]} onClose={() => setOpen(false)} />}
    </>
  );
}
