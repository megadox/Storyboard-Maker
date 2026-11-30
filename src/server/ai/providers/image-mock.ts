import crypto from "node:crypto";
import { cancelledError, type ImageProvider } from "../types";
import { solidPng } from "./png";

/** 네트워크 없는 이미지 제공자: 프롬프트 해시로 색을 정한 단색 PNG */
export const mockImageProvider: ImageProvider = {
  id: "mock",
  async generateImage(req) {
    if (req.signal?.aborted) throw cancelledError();
    const h = crypto.createHash("sha256").update(req.prompt).digest();
    const [w, hgt] = req.aspect === "9:16" ? [180, 320] : req.aspect === "1:1" ? [256, 256] : [320, 180];
    return { bytes: solidPng(w, hgt, [h[0], h[1], h[2]]), width: w, height: hgt, model: "mock-image-1" };
  },
  async healthCheck() {
    return { ok: true, detail: "항상 사용 가능 (가짜 이미지)" };
  },
};
