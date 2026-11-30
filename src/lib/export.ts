/** 내보내기 (F14) — Markdown 아웃라인. */
import type { ProjectBundle } from "./types";
import { REL_LABEL, ROLE_LABEL } from "./labels";

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function toMarkdown(b: ProjectBundle): string {
  const { project, characters, relationships, chapters, structures } = b;
  const structure = structures.find((s) => s.id === project.selectedStructureId) ?? null;
  const nameOf = new Map(characters.map((c) => [c.id, c.name]));
  const out: string[] = [];
  out.push(`# ${project.title}`, "");
  const meta = [project.genre, project.targetLength, project.tone, structure?.title].filter(Boolean).join(" · ");
  if (meta) out.push(`_${meta}_`, "");
  if (project.logline) out.push(`> ${project.logline}`, "");

  out.push("## 등장인물", "", "| 이름 | 역할 | 목표 | 결핍 | 아크 |", "|---|---|---|---|---|");
  for (const c of characters) out.push(`| ${esc(c.name)} | ${ROLE_LABEL[c.role]} | ${esc(c.goal)} | ${esc(c.flaw)} | ${esc(c.arc)} |`);
  out.push("");

  if (relationships.length) {
    out.push("## 관계", "");
    for (const r of relationships) {
      const range = r.validFrom || r.validTo ? ` (${r.validFrom ?? "처음"}~${r.validTo ?? "끝"}장)` : "";
      out.push(`- **${nameOf.get(r.sourceId)}** ${r.direction === "one" ? "→" : "↔"} **${nameOf.get(r.targetId)}**: ${r.label || REL_LABEL[r.type]}${r.hidden ? " _(숨겨진 관계)_" : ""}${range}`);
    }
    out.push("");
  }

  if (chapters.length) {
    out.push("## 구조", "");
    let n = 0;
    const acts = Math.max(structure?.acts.length ?? 0, ...chapters.map((c) => c.actIndex + 1));
    for (let a = 0; a < acts; a++) {
      const list = chapters.filter((c) => c.actIndex === a);
      out.push(`### ${structure?.acts[a]?.name ?? `${a + 1}막`}`, "");
      for (const c of list) {
        n++;
        const who = c.characterIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ");
        out.push(`${n}. **${c.title}**${c.beat ? ` · ${c.beat}` : ""} — 긴장도 ${c.tension}`);
        if (c.summary) out.push(`   ${c.summary}`);
        if (who) out.push(`   _등장: ${who}_`);
        for (const [i, s] of (b.scenes ?? []).filter((s) => s.chapterId === c.id).entries()) out.push(`   - 씬 ${i + 1}. ${s.title}${s.summary ? ` — ${s.summary}` : ""}`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}

/**
 * 원고 내보내기 (F22, docs/02 §6.6): 제목 → 막 → N장 제목 → 현재 원고 본문. 미작성 장은 "(미작성)".
 * bodies: 원고 id → 본문
 */
export function toManuscript(b: ProjectBundle, bodies: Map<string, string>, kind: "md" | "txt"): string {
  const { project, chapters, structures } = b;
  const structure = structures.find((s) => s.id === project.selectedStructureId) ?? null;
  const out: string[] = [];
  const acts = Math.max(structure?.acts.length ?? 0, ...chapters.map((c) => c.actIndex + 1), 0);
  out.push(kind === "md" ? `# ${project.title}` : project.title, "");
  let n = 0;
  for (let a = 0; a < acts; a++) {
    const list = chapters.filter((c) => c.actIndex === a);
    if (!list.length) continue;
    const actName = structure?.acts[a]?.name ?? `${a + 1}막`;
    out.push(kind === "md" ? `## ${actName}` : `[${actName}]`, "");
    for (const c of list) {
      n++;
      out.push(kind === "md" ? `### ${n}장 ${c.title}` : `${n}장 ${c.title}`, "");
      const body = c.currentManuscriptId ? bodies.get(c.currentManuscriptId) : undefined;
      out.push(body?.trim() || "(미작성)", "");
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
