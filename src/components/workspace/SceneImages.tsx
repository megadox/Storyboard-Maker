"use client";
/** 씬 이미지 (F34, docs/02 §10.5): 선택 이미지 미리보기, 만들기·다시 만들기, 후보 선택·삭제 */
import { useCallback, useEffect, useState } from "react";
import { api, del, patch, post } from "@/lib/api";
import type { MediaAsset } from "@/lib/types";
import { ImageViewer } from "./ImageViewer";

const src = (a: MediaAsset) => `/api/media/${a.id}/file`;

export function SceneImages({ sceneId, title, onChange }: { sceneId: string; title: string; onChange?: () => void }) {
  const [images, setImages] = useState<MediaAsset[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<number | null>(null);

  const fetchImages = useCallback(() => api<{ images: MediaAsset[] }>(`/api/scenes/${sceneId}/images`).then((r) => r.images), [sceneId]);
  const load = useCallback(async () => {
    try {
      setImages(await fetchImages());
    } catch (e) {
      setError((e as Error).message);
    }
  }, [fetchImages]);

  useEffect(() => {
    let live = true;
    fetchImages().then(
      (list) => live && setImages(list),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [fetchImages]);

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      await post(`/api/scenes/${sceneId}/images`);
      await load();
      onChange?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const select = async (a: MediaAsset) => {
    if (a.selected) return;
    await patch(`/api/media/${a.id}`, { selected: true }).catch((e: Error) => setError(e.message));
    await load();
    onChange?.();
  };
  const remove = async (a: MediaAsset) => {
    if (!confirm("이 이미지를 삭제할까요? 되돌릴 수 없습니다.")) return;
    await del(`/api/media/${a.id}`).catch((e: Error) => setError(e.message));
    await load();
  };

  const current = images?.find((a) => a.selected) ?? null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[12px] text-muted">이미지</span>
        <button type="button" className="btn ml-auto px-2.5! py-1! text-[12px]" disabled={busy || images === null} onClick={generate}>
          {busy ? "만드는 중… (약 1분)" : images?.length ? "다시 만들기" : "이미지 만들기"}
        </button>
      </div>
      {current && (
        <button type="button" onClick={() => setView(images!.indexOf(current))} title="크게 보기" aria-label={`${title} 장면 이미지 크게 보기`} className="block cursor-zoom-in overflow-hidden rounded border border-line p-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 API 가 주는 생성 이미지 */}
          <img src={src(current)} alt={`${title} 장면 이미지`} width={current.width} height={current.height} className="block h-auto w-full" />
        </button>
      )}
      {images && images.length > 1 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="이미지 후보">
          {images.map((a, i) => (
            <li key={a.id} className="relative">
              <button type="button" onClick={() => select(a)} aria-pressed={a.selected} aria-label={`후보 ${images.length - i}${a.selected ? " (선택됨)" : " 선택"}`} className={`block overflow-hidden rounded border-2 p-0 ${a.selected ? "border-accent" : "border-transparent"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 썸네일 */}
                <img src={src(a)} alt="" width={64} height={Math.round((64 * a.height) / Math.max(1, a.width))} className="block h-auto w-16" />
              </button>
              {!a.selected && (
                <button type="button" onClick={() => remove(a)} aria-label={`후보 ${images.length - i} 삭제`} className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-surface text-[10px] leading-none text-warn shadow">
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {view !== null && images && images.length > 0 && (
        <ImageViewer
          images={images.map((a, i) => ({ id: a.id, label: `${title} · 후보 ${images.length - i}${a.selected ? " (선택됨)" : ""}` }))}
          start={view}
          onClose={() => setView(null)}
          actions={(img) => {
            const a = images.find((x) => x.id === img.id);
            return a && !a.selected ? (
              <button type="button" className="btn-primary px-2.5! py-1!" onClick={() => void select(a)}>
                이 이미지 선택
              </button>
            ) : null;
          }}
        />
      )}
      {error && (
        <p role="alert" className="m-0 text-[12px] text-warn">
          {error}
        </p>
      )}
    </div>
  );
}
