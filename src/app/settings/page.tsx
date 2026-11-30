"use client";
import { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { api, put } from "@/lib/api";
import { PROVIDER_DESC, PROVIDER_LABEL, STEP_LABEL } from "@/lib/labels";
import type { ProviderId, Settings } from "@/lib/types";
import { IMAGE_PROVIDER_IDS, PROVIDER_IDS } from "@/lib/types";

interface Health {
  id: ProviderId;
  ok: boolean;
  detail: string;
  keyMasked: string | null;
}
const KEYED = ["claude-api", "openai", "gemini"] as const;
type Keyed = (typeof KEYED)[number];
const STEPS = ["extract", "relate", "structure", "summarize", "regenerate", "write", "rewrite", "derive", "detail", "appearance"] as const;

function Dot({ h }: { h?: Health }) {
  return <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: !h ? "#CFCDC6" : h.ok ? "#15803D" : "#C2410C" }} />;
}

function KeyField({ id, h, onSaved }: { id: Keyed; h?: Health; onSaved: (h: Health) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          const r = await put<{ health: Health; keyMasked: string }>("/api/settings/keys", { provider: id, key });
          setKey("");
          onSaved(r.health);
          setMsg(r.health.ok ? "저장됨 · 연결 확인" : `저장됨 · ${r.health.detail}`);
        } catch (err) {
          setMsg((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={`key-${id}`} className="sr-only">
        {PROVIDER_LABEL[id]} API 키
      </label>
      <input id={`key-${id}`} type="password" autoComplete="off" className="input-sm max-w-[320px] flex-1" value={key} onChange={(e) => setKey(e.target.value)} placeholder={h?.keyMasked ? `저장됨 ${h.keyMasked}` : "API 키 입력"} />
      <button type="submit" className="btn px-3! py-1.5!" disabled={busy || !key.trim()}>
        {busy ? "확인 중…" : "저장 후 연결 확인"}
      </button>
      {msg && <span className="text-[12px] text-muted">{msg}</span>}
    </form>
  );
}

export default function SettingsPage() {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [health, setHealth] = useState<Health[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  const loadHealth = useCallback((force = false) => {
    api<{ providers: Health[] }>(`/api/providers/health${force ? "?force=1" : ""}`)
      .then((d) => setHealth(d.providers))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api<{ settings: Settings }>("/api/settings").then((d) => {
      setSaved(d.settings);
      setS(d.settings);
    });
    loadHealth();
  }, [loadHealth]);

  if (!s || !saved) {
    return (
      <div className="min-h-screen">
        <Header crumb={<span className="font-medium text-ink">설정</span>} />
        <main className="p-8 text-muted">불러오는 중…</main>
      </div>
    );
  }

  const dirty = JSON.stringify(s) !== JSON.stringify(saved);
  const hOf = (id: ProviderId) => health.find((h) => h.id === id);
  const setStep = (step: (typeof STEPS)[number], provider: string) => {
    const next = { ...s.stepProviders };
    if (provider) next[step] = { provider: provider as ProviderId };
    else delete next[step];
    setS({ ...s, stepProviders: next });
  };

  async function save() {
    try {
      const r = await put<{ settings: Settings }>("/api/settings", s);
      setSaved(r.settings);
      setS(r.settings);
      setStatus("저장했습니다.");
      loadHealth(true);
    } catch (e) {
      setStatus((e as Error).message);
    }
  }

  return (
    <div className="min-h-screen pb-24">
      <Header crumb={<span className="font-medium text-ink">설정</span>} />
      <main className="mx-auto flex max-w-[880px] flex-col gap-6 px-6 py-8">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="m-0 text-[24px] font-bold">AI 제공자</h1>
            <p className="mt-1 text-muted">분석에 쓸 기본 제공자를 고르세요. 프로젝트나 단계별로 바꿀 수도 있습니다.</p>
          </div>
          <button type="button" className="btn" onClick={() => loadHealth(true)}>
            상태 다시 확인
          </button>
        </div>

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="sr-only">기본 제공자</legend>
          {PROVIDER_IDS.map((id) => {
            const h = hOf(id);
            const on = s.defaultProvider === id;
            return (
              <div key={id} className={`flex flex-col gap-3 rounded-xl border bg-surface p-4 ${on ? "border-2 border-accent" : "border-line"}`}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="radio" name="provider" checked={on} onChange={() => setS({ ...s, defaultProvider: id })} className="mt-1 accent-accent" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <b className="font-bold">{PROVIDER_LABEL[id]}</b>
                      {on && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] text-white">기본</span>}
                    </span>
                    <span className="text-[13px] text-muted">{PROVIDER_DESC[id]}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <Dot h={h} />
                    {h?.detail ?? "확인 중"}
                  </span>
                </label>
                <div className="flex flex-wrap items-center gap-3 pl-7">
                  {id !== "mock" && (
                    <div className="flex items-center gap-2">
                      <label htmlFor={`model-${id}`} className="text-[12px] text-muted">
                        모델
                      </label>
                      <input id={`model-${id}`} className="input-sm w-[200px]!" value={s.models[id] ?? ""} onChange={(e) => setS({ ...s, models: { ...s.models, [id]: e.target.value } })} placeholder="기본값" />
                    </div>
                  )}
                  {(KEYED as readonly string[]).includes(id) && <KeyField id={id as Keyed} h={h} onSaved={(nh) => setHealth((hs) => hs.map((x) => (x.id === nh.id ? nh : x)))} />}
                  {id === "claude-cli" && (
                    <>
                      {(
                        [
                          ["concurrency", "동시 실행", 1, 4],
                          ["retries", "재시도", 0, 5],
                          ["timeoutSec", "제한 시간(초)", 30, 900],
                          ["writeTimeoutSec", "집필 제한 시간(초)", 60, 1800],
                        ] as const
                      ).map(([k, label, min, max]) => (
                        <div key={k} className="flex items-center gap-2">
                          <label htmlFor={`cli-${k}`} className="text-[12px] text-muted">
                            {label}
                          </label>
                          <input id={`cli-${k}`} type="number" min={min} max={max} className="input-sm w-20!" value={s.cli[k]} onChange={(e) => setS({ ...s, cli: { ...s.cli, [k]: Number(e.target.value) } })} />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </fieldset>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="m-0 text-[16px] font-bold">단계별 제공자</h2>
          <p className="m-0 text-[13px] text-muted">비워 두면 프로젝트 지정값 → 기본 제공자 순으로 씁니다.</p>
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              {STEPS.map((st) => (
                <tr key={st} className="border-t border-line">
                  <th className="w-40 py-2 text-left font-medium">
                    <label htmlFor={`step-${st}`}>{STEP_LABEL[st]}</label>
                  </th>
                  <td className="py-2">
                    <select id={`step-${st}`} className="input-sm max-w-[260px]" value={s.stepProviders[st]?.provider ?? ""} onChange={(e) => setStep(st, e.target.value)}>
                      <option value="">기본값 따름</option>
                      {PROVIDER_IDS.map((p) => (
                        <option key={p} value={p}>
                          {PROVIDER_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="m-0 text-[16px] font-bold">씬 이미지</h2>
          <p className="m-0 text-[13px] text-muted">Codex CLI 는 로그인한 ChatGPT 구독 쿼터를 씁니다. 이미지 1장에 약 1분 걸립니다.</p>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="img-provider" className="text-[12px] text-muted">
              제공자
            </label>
            <select id="img-provider" className="input-sm max-w-[200px]" value={s.image.provider} onChange={(e) => setS({ ...s, image: { ...s.image, provider: e.target.value as Settings["image"]["provider"] } })}>
              {IMAGE_PROVIDER_IDS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABEL[p]}
                </option>
              ))}
            </select>
            <label htmlFor="img-model" className="text-[12px] text-muted">
              모델
            </label>
            <input id="img-model" className="input-sm w-[200px]!" value={s.image.model} onChange={(e) => setS({ ...s, image: { ...s.image, model: e.target.value } })} placeholder="기본값" />
            <label htmlFor="img-timeout" className="text-[12px] text-muted">
              제한 시간(초)
            </label>
            <input id="img-timeout" type="number" min={60} max={900} className="input-sm w-20!" value={s.image.timeoutSec} onChange={(e) => setS({ ...s, image: { ...s.image, timeoutSec: Number(e.target.value) } })} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="img-style" className="text-[12px] text-muted">
              화풍 문구(모든 이미지 프롬프트 앞에 들어감)
            </label>
            <textarea id="img-style" className="input-sm resize-y" rows={2} maxLength={600} value={s.image.style} onChange={(e) => setS({ ...s, image: { ...s.image, style: e.target.value } })} />
          </div>
        </section>
        <p className="m-0 text-[12px] text-muted">API 키는 이 컴퓨터의 .env.local 에만 저장되며 화면에는 마스킹된 값만 표시됩니다.</p>
      </main>

      <div className="fixed inset-x-0 bottom-0 flex items-center justify-end gap-3 border-t border-line bg-surface px-6 py-3">
        {status && <span className="mr-auto text-[13px] text-muted">{status}</span>}
        <button type="button" className="btn-ghost" disabled={!dirty} onClick={() => setS(saved)}>
          되돌리기
        </button>
        <button type="button" className="btn-primary" disabled={!dirty} onClick={save}>
          저장
        </button>
      </div>
    </div>
  );
}
