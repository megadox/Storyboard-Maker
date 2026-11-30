"use client";
/** 인물 대표 이미지 (docs/02 §10.6a): 현재 대표, 초상 만들기, 후보 중 대표 지정·해제 */
import { useCallback, useEffect, useState } from "react";
import { api, post, put } from "@/lib/api";
import type { Character, MediaAsset } from "@/lib/types";
import { ImageViewer } from "./ImageViewer";

const src = (id: string) => `/api/media/${id}/file`;

export function CharacterReference({ c, onChange }: { c: Character; onChange: () => void }) {
  const [images, setImages] = useState<MediaAsset[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<number | null>(null);

  const fetchImages = useCallback(() => api<{ images: MediaAsset[] }>(`/api/characters/${c.id}/images`).then((r) => r.images), [c.id]);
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

  const portrait = async () => {
    setBusy(true);
    setError("");
    try {
      await post(`/api/characters/${c.id}/portrait`);
      await load();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setRef = async (assetId: string | null) => {
    setError("");
    try {
      await put(`/api/characters/${c.id}/reference`, { assetId });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const ref = c.refAssetId && images?.some((a) => a.id === c.refAssetId) ? c.refAssetId : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[12px] text-muted">대표 이미지 (씬 이미지에서 같은 얼굴 유지)</span>
        <button type="button" className="btn ml-auto px-2.5! py-1! text-[12px]" disabled={busy} onClick={portrait}>
          {busy ? "만드는 중… (약 1분)" : "초상 만들기"}
        </button>
      </div>
      {ref ? (
        <div className="flex items-start gap-2">
          <button type="button" onClick={() => setView(Math.max(0, images!.findIndex((a) => a.id === ref)))} title="크게 보기" aria-label={`${c.name} 대표 이미지 크게 보기`} className="block cursor-zoom-in rounded p-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 API 가 주는 생성 이미지 */}
            <img src={src(ref)} alt={`${c.name} 대표 이미지`} className="block h-24 w-24 rounded border border-line object-cover" />
          </button>
          <button type="button" className="btn-ghost px-1.5! py-0.5! text-[12px]" onClick={() => setRef(null)}>
            대표 해제
          </button>
        </div>
      ) : (
        <p className="m-0 text-[12px] text-faint">없음 — 초상을 만들거나 아래 후보에서 고르세요.</p>
      )}
      {images && images.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={`${c.name} 대표 후보`}>
          {images.map((a, i) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => a.id !== ref && setRef(a.id)}
                aria-pressed={a.id === ref}
                aria-label={`후보 ${i + 1}${a.characterId ? " (초상)" : " (씬 이미지)"}${a.id === ref ? " — 대표" : " 대표로 지정"}`}
                className={`block overflow-hidden rounded border-2 p-0 ${a.id === ref ? "border-accent" : "border-transparent"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 썸네일 */}
                <img src={src(a.id)} alt="" className="block h-12 w-12 object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {images && images.length > 0 && (
        <button type="button" className="btn-ghost self-start px-1.5! py-0.5! text-[12px]" onClick={() => setView(0)}>
          후보 크게 보기 ({images.length})
        </button>
      )}
      {view !== null && images && images.length > 0 && (
        <ImageViewer
          images={images.map((a, i) => ({ id: a.id, label: `${c.name} · 후보 ${i + 1}${a.characterId ? " (초상)" : " (씬 이미지)"}${a.id === ref ? " — 대표" : ""}` }))}
          start={view}
          onClose={() => setView(null)}
          actions={(img) =>
            img.id !== ref ? (
              <button type="button" className="btn-primary px-2.5! py-1!" onClick={() => void setRef(img.id)}>
                대표로 지정
              </button>
            ) : null
          }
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
