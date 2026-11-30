"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PROVIDER_LABEL } from "@/lib/labels";
import type { ProviderId } from "@/lib/types";

interface Health {
  providers: { id: ProviderId; ok: boolean; detail: string }[];
  effective: { provider: ProviderId };
}

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 text-[16px] font-bold text-ink hover:text-ink">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2F55D4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <path d="M14 17.5h7M17.5 14v7" />
      </svg>
      스토리보드
    </Link>
  );
}

/** 헤더 제공자 배지 (F16) */
export function ProviderBadge() {
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/providers/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => alive && setH(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const id = h?.effective.provider;
  const st = h?.providers.find((p) => p.id === id);
  const mode = id === "claude-cli" || id === "codex-cli" ? "로컬" : id === "mock" ? "테스트" : "API";
  return (
    <Link href="/settings" className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[13px] text-ink hover:text-ink" title={st?.detail}>
      <span className="h-2 w-2 rounded-full" style={{ background: !h ? "#CFCDC6" : st?.ok ? "#15803D" : "#C2410C" }} />
      {id ? `${PROVIDER_LABEL[id].replace(" (테스트)", "")} · ${mode}` : "제공자 확인 중"}
    </Link>
  );
}

export function Header({ crumb, children, right }: { crumb?: React.ReactNode; children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line bg-surface px-6 py-3">
      <Logo />
      {crumb && (
        <div className="flex min-w-0 items-center gap-2 text-muted">
          <span>/</span>
          {crumb}
        </div>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-3">
        {children}
        {right ?? <ProviderBadge />}
      </div>
    </header>
  );
}

export function Steps({ current }: { current: 1 | 2 | 3 }) {
  const items = ["스토리 입력", "구조안 선택", "작업공간"];
  return (
    <ol aria-label="진행 단계" className="m-0 flex list-none flex-wrap gap-2 p-0 text-[13px]">
      {items.map((t, i) => {
        const n = i + 1;
        const cls = n === current ? "bg-accent text-white" : n < current ? "bg-accent-soft text-accent-ink" : "bg-chip text-muted";
        return (
          <li key={t} className={`rounded-full px-3 py-1.5 ${cls}`} aria-current={n === current ? "step" : undefined}>
            {n} {t}
            {n < current ? " ✓" : ""}
          </li>
        );
      })}
    </ol>
  );
}
