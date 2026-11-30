/** 씬 이미지 (docs/02 §10.6 AC) — mock 이미지 제공자, 임시 DB */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useTempDb } from "./helpers";
import { createProject, deleteProject } from "@/server/repo/projects";
import { createChapter, createCharacter, updateCharacter } from "@/server/repo/entities";
import { addScene, deleteScene } from "@/server/repo/scenes";
import { assetFilePath, deleteAsset, getAsset, listCharacterImages, listSceneImages, mediaRoot, removeProjectMedia, selectAsset, trimSceneImages } from "@/server/repo/media";
import { getCharacter } from "@/server/repo/entities";
import { buildImagePrompt, NO_PEOPLE, defaultExpression, generateAppearance, generateCharacterPortrait, generateSceneImage, NO_TEXT, pickReferences, pickShot, PROMPT_MAX, setCharacterReference, SHOTS, stripNumbers } from "@/server/images";
import { IMAGE_PROVIDERS } from "@/server/ai/providers";
import { pngSize, solidPng } from "@/server/ai/providers/png";
import { findGeneratedImage, parseThreadId } from "@/server/ai/providers/image-codex-cli";
import { MIGRATIONS } from "@/server/migrations";
import { mockFixture, mockProvider } from "@/server/ai/providers/mock";
import { AppearanceOutput } from "@/lib/schemas";

let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());

let seq = 0;
function setup() {
  seq++;
  const p = createProject({ title: `이미지 ${seq}`, genre: "판타지" });
  const a = createCharacter(p.id, { name: "서하", role: "protagonist", description: "궁녀. 조용하지만 단단하다" });
  const b = createCharacter(p.id, { name: "이건", role: "ally", description: "호위 무사" });
  updateCharacter(a.id, { appearance: "late teens, long black hair in a braid, pale blue hanbok" });
  const ch = createChapter(p.id, { actIndex: 0, title: "달빛 아래", characterIds: [a.id, b.id] });
  const sc = addScene(p.id, ch.id, { title: "연못가의 문양", summary: "서하가 연못에서 빛나는 문양을 본다", setting: "보름달, 안개 낀 궁 정원", povCharacterId: a.id, characterIds: [a.id, b.id] });
  return { p, a, b, ch, sc };
}

describe("AC1 마이그레이션 5번", () => {
  it("4번까지 적용된 DB 에 5번을 적용해도 행 수가 그대로다", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-mig-"));
    const db = new DatabaseSync(path.join(dir, "m.db"));
    db.exec("PRAGMA foreign_keys = ON");
    MIGRATIONS.slice(0, 4).forEach((m) => db.exec(m));
    db.prepare("INSERT INTO projects (id, title, created_at, updated_at) VALUES ('p','t','x','x')").run();
    db.prepare("INSERT INTO characters (id, project_id, name, created_at) VALUES ('c','p','n','x')").run();
    MIGRATIONS.slice(4).forEach((m) => db.exec(m));
    expect((db.prepare("SELECT COUNT(*) AS n FROM characters").get() as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT appearance FROM characters").get() as { appearance: string }).appearance).toBe("");
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("AC2 프롬프트 조립", () => {
  const base = {
    style: "Anime still",
    aspect: "16:9",
    chapterTitle: "달빛 아래",
    scene: { title: "연못", summary: "서하가 문양을 본다", setting: "보름달", povCharacterId: "a", characterIds: ["a", "b", "zz"] },
    characters: [
      { id: "a", name: "서하", appearance: "long black braid", description: "궁녀" },
      { id: "b", name: "이건", appearance: "", description: "호위 무사. 키가 크다" },
      { id: "c", name: "등장 안 함", appearance: "red hair", description: "" },
    ],
  };
  it("외형 시트, 외형이 비면 설명, 등장 인물만 들어간다", () => {
    const p = buildImagePrompt(base);
    expect(p).toContain("Anime still");
    expect(p).toContain("서하 (point-of-view character): long black braid");
    expect(p).toContain("이건: 호위 무사. 키가 크다");
    expect(p).not.toContain("red hair");
    expect(p).toContain("No text");
  });
  it("심리는 표정·몸짓 줄로 들어가고, 서사는 넣지 않으며, 구도는 긴장도·순서로 바뀐다", () => {
    const p = buildImagePrompt({ ...base, scene: { ...base.scene, psychology: "두려움을 억누르는 떨림", tension: 8, orderIndex: 0 } });
    expect(p).toMatch(/Facial expressions and body language \(.*clenched jaw.*\): 두려움을 억누르는 떨림/);
    // 표정 줄이 배경 줄보다 앞에 온다
    expect(p.indexOf("Facial expressions")).toBeLessThan(p.indexOf("Setting and atmosphere"));
    expect(p).toContain(`Camera: ${SHOTS.high[0]}`);
    expect(buildImagePrompt({ ...base, scene: { ...base.scene, tension: 8, orderIndex: 1 } })).toContain(SHOTS.high[1]);
    expect(buildImagePrompt({ ...base, scene: { ...base.scene, tension: 2, orderIndex: 0 } })).toContain(SHOTS.low[0]);
    expect(pickShot(5, 4)).toBe(SHOTS.mid[1]);
    expect(buildImagePrompt(base)).not.toContain("Facial expressions and body language");
  });
  it("표정 지정이 심리보다 우선하고, 둘 다 없으면 긴장도 기본 표정, 참조가 있으면 참조 표정 무시를 적는다", () => {
    const p = buildImagePrompt({ ...base, scene: { ...base.scene, expression: "눈물을 참는 굳은 얼굴", psychology: "슬픔", tension: 3 } });
    expect(p).toContain("Facial expressions (REQUIRED, the most important part — draw exactly this): 눈물을 참는 굳은 얼굴");
    expect(p).toContain("Inner feelings behind it: 슬픔");
    expect(buildImagePrompt({ ...base, scene: { ...base.scene, tension: 8 } })).toContain(`Facial expressions: ${defaultExpression(8)}`);
    expect(defaultExpression(8)).toContain("no smiles");
    expect(defaultExpression(2)).not.toContain("no smiles");
    expect(buildImagePrompt(base)).not.toContain("Ignore any smile");
    expect(buildImagePrompt({ ...base, refs: { a: 1 } })).toContain("Ignore any smile or expression in them");
  });
  it("요약·배경의 수치와 퍼센트는 빼고, 화면·계기판 글자도 금지한다", () => {
    const p = buildImagePrompt({ ...base, scene: { ...base.scene, summary: "출력을 140%로 올리자 1.2 G가 1.5 G로 오른다", setting: "계기판 3개가 깜빡인다" } });
    expect(p).not.toMatch(/140|1\.2|1\.5|계기판 3/);
    expect(p).toContain("출력을 로 올리자 G가 G로 오른다");
    expect(p).toContain(NO_TEXT);
    expect(stripNumbers("정격 140 퍼센트, 좋다")).toBe("정격, 좋다");
  });
  it("배경만: 인물·참조·표정 없이 사람 금지, 인물 작게: 인물은 넣되 원경", () => {
    const p = buildImagePrompt({ ...base, refs: { a: 1 }, scene: { ...base.scene, imageMode: "scenery", psychology: "절망", expression: "웃음" } });
    expect(p).not.toContain("Characters in frame");
    expect(p).not.toContain("long black braid");
    expect(p).not.toContain("ref-1");
    expect(p).not.toContain("Facial expressions");
    expect(p).toContain(NO_PEOPLE);
    expect(p).toContain("Mood to express through light, weather, color and composition: 절망");
    expect(p).toContain("Place and atmosphere (the subject of the image): 보름달");
    const q = buildImagePrompt({ ...base, scene: { ...base.scene, imageMode: "small", tension: 9 } });
    expect(q).toContain("서하 (point-of-view character)");
    expect(q).toContain("characters are small figures");
    expect(q).not.toContain(SHOTS.high[0]);
  });
  it(`${PROMPT_MAX}자를 넘지 않는다`, () => {
    const long = "가".repeat(5000);
    const p = buildImagePrompt({ ...base, style: long, scene: { ...base.scene, summary: long, setting: long } });
    expect(p.length).toBeLessThanOrEqual(PROMPT_MAX);
  });
});

describe("AC3~4 생성·선택", () => {
  it("PNG 가 저장되고 메타가 파일과 맞으며, 새 이미지만 선택된다", async () => {
    const { sc } = setup();
    const first = await generateSceneImage(sc.id);
    const file = assetFilePath(first.id)!;
    expect(file.startsWith(mediaRoot())).toBe(true);
    const buf = fs.readFileSync(file);
    expect(pngSize(buf)).toEqual({ width: first.width, height: first.height });
    expect(buf.length).toBe(first.bytes);
    expect(first.selected).toBe(true);
    expect(first.prompt).toContain("long black hair");
    expect(first.prompt).not.toContain("원고");

    const second = await generateSceneImage(sc.id);
    let list = listSceneImages(sc.id);
    expect(list.map((x) => x.id)).toEqual([second.id, first.id]);
    expect(list.filter((x) => x.selected).map((x) => x.id)).toEqual([second.id]);

    selectAsset(first.id);
    list = listSceneImages(sc.id);
    expect(list.filter((x) => x.selected).map((x) => x.id)).toEqual([first.id]);
  });

  it("후보 상한을 넘으면 선택 안 된 오래된 것부터 지운다", async () => {
    const { sc } = setup();
    const a = await generateSceneImage(sc.id);
    const b = await generateSceneImage(sc.id);
    const c = await generateSceneImage(sc.id);
    selectAsset(a.id);
    trimSceneImages(sc.id, 2);
    const ids = listSceneImages(sc.id).map((x) => x.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(c.id);
    expect(ids).not.toContain(b.id);
  });
});

describe("AC5 삭제·정리", () => {
  it("씬 삭제 → 행 cascade, 다음 생성 때 파일 정리, 프로젝트 삭제 → 폴더 삭제", async () => {
    const { p, ch, sc } = setup();
    const img = await generateSceneImage(sc.id);
    const file = assetFilePath(img.id)!;
    deleteScene(sc.id);
    expect(getAsset(img.id)).toBeNull();
    expect(fs.existsSync(file)).toBe(true);

    const sc2 = addScene(p.id, ch.id, { title: "다른 씬" });
    await generateSceneImage(sc2.id);
    expect(fs.existsSync(file)).toBe(false);

    const dir = path.dirname(assetFilePath(listSceneImages(sc2.id)[0].id)!);
    deleteProject(p.id);
    removeProjectMedia(p.id);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("AC6 동시 생성", () => {
  it("같은 씬을 동시에 만들면 두 번째는 409", async () => {
    const { sc } = setup();
    const r = await Promise.allSettled([generateSceneImage(sc.id), generateSceneImage(sc.id)]);
    expect(r[0].status).toBe("fulfilled");
    expect(r[1].status).toBe("rejected");
    expect((r[1] as PromiseRejectedResult).reason.status).toBe(409);
  });
});

describe("AC7 codex-cli 출력 해석", () => {
  it("thread.started 의 thread_id 를 읽는다", () => {
    const out = ['{"type":"thread.started","thread_id":"01a2-bc"}', '{"type":"turn.started"}', "garbage"].join("\n");
    expect(parseThreadId(out)).toBe("01a2-bc");
    expect(parseThreadId('{"type":"turn.started"}')).toBeNull();
  });
  it("generated_images/<thread> 의 최신 PNG 를 찾고, 이상한 id 는 거부한다", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "sb-codex-home-"));
    const d = path.join(home, "generated_images", "t1");
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "a.png"), solidPng(2, 2, [0, 0, 0]));
    expect(findGeneratedImage("t1", home)).toBe(path.join(d, "a.png"));
    expect(findGeneratedImage("../t1", home)).toBeNull();
    expect(findGeneratedImage("none", home)).toBeNull();
    fs.rmSync(home, { recursive: true, force: true });
  });
  it("pngSize 는 PNG 가 아니면 null", () => {
    expect(pngSize(Buffer.from("not a png at all, really not"))).toBeNull();
    expect(pngSize(solidPng(7, 3, [1, 2, 3]))).toEqual({ width: 7, height: 3 });
  });
});

describe("AC9~12 인물 대표 이미지", () => {
  it("pickReferences: 대표 있는 인물만, 시점 인물 먼저, 최대 3명", () => {
    const chars = ["a", "b", "c", "d", "e"].map((id) => ({ id, refAssetId: id === "b" ? null : `r-${id}` }));
    expect(pickReferences({ povCharacterId: "e", characterIds: ["a", "b", "c", "d"] }, chars).map((r) => r.characterId)).toEqual(["e", "a", "c"]);
  });

  it("프롬프트에 참조 번호가 들어간다", () => {
    const p = buildImagePrompt({
      style: "s", aspect: "16:9", chapterTitle: "c",
      scene: { title: "t", summary: "", setting: "", povCharacterId: null, characterIds: ["a", "b"] },
      characters: [{ id: "a", name: "서하", appearance: "x", description: "" }, { id: "b", name: "이건", appearance: "y", description: "" }],
      refs: { b: 1 },
    });
    expect(p).toMatch(/이건: y — SAME PERSON as in reference image ref-1\.png/);
    expect(p).not.toMatch(/서하: x — SAME/);
  });

  it("초상 → 자동 대표, 씬 생성 시 대표 파일이 첨부된다, 다른 인물 이미지는 거부, 삭제 시 해제", async () => {
    const { a, b, sc } = setup();
    const portrait = await generateCharacterPortrait(a.id);
    expect(portrait.characterId).toBe(a.id);
    expect(portrait.sceneId).toBeNull();
    expect(getCharacter(a.id)!.refAssetId).toBe(portrait.id);

    const spy = vi.spyOn(IMAGE_PROVIDERS.mock, "generateImage");
    const img = await generateSceneImage(sc.id);
    const req = spy.mock.calls[0][0];
    spy.mockRestore();
    expect(req.references).toEqual([assetFilePath(portrait.id)]);
    expect(img.prompt).toContain("ref-1.png");

    // 씬 이미지는 등장 인물 b 의 후보, 초상은 a 의 것만
    expect(listCharacterImages(b.id).map((x) => x.id)).toEqual([img.id]);
    expect(() => setCharacterReference(b.id, portrait.id)).toThrow(/대표로 지정/);
    setCharacterReference(b.id, img.id);
    expect(getCharacter(b.id)!.refAssetId).toBe(img.id);

    deleteAsset(portrait.id);
    expect(getCharacter(a.id)!.refAssetId).toBeNull();
    setCharacterReference(b.id, null);
    expect(getCharacter(b.id)!.refAssetId).toBeNull();
  });
});

describe("AC13~14 외형 자동 작성", () => {
  it("이름·역할·설명으로 외형을 쓰고 저장한다. 다른 인물은 구분용으로만 들어간다", async () => {
    const { b } = setup();
    const spy = vi.spyOn(mockProvider, "generateStructured");
    const c = await generateAppearance(b.id);
    const req = spy.mock.calls[0][0];
    spy.mockRestore();
    expect(req.step).toBe("appearance");
    expect(req.prompt).toContain("Name: 이건");
    expect(req.prompt).toContain("호위 무사");
    expect(req.prompt).toContain("- 서하");
    expect(c.appearance).toBe(AppearanceOutput.parse(mockFixture("appearance")).appearance);
    expect(getCharacter(b.id)!.appearance).toBe(c.appearance);
  });
  it("외형이 빈 인물의 초상을 만들면 외형을 먼저 쓰고 초상 프롬프트에 넣는다", async () => {
    const { b } = setup();
    expect(getCharacter(b.id)!.appearance).toBe("");
    const img = await generateCharacterPortrait(b.id);
    const look = getCharacter(b.id)!.appearance;
    expect(look.length).toBeGreaterThan(0);
    expect(img.prompt).toContain(look);
  });
});
