import { describe, expect, it } from "vitest";
import { parseCodexEvents } from "@/server/ai/providers/codex-cli";

describe("parseCodexEvents", () => {
  it("마지막 agent_message 와 사용량을 읽는다", () => {
    const out = [
      '{"type":"thread.started","thread_id":"t"}',
      '{"type":"item.completed","item":{"id":"0","type":"reasoning","text":"생각"}}',
      '{"type":"item.completed","item":{"id":"1","type":"agent_message","text":"초안"}}',
      "잡음 줄",
      '{"type":"item.completed","item":{"id":"2","type":"agent_message","text":"{\\"a\\":1}"}}',
      '{"type":"turn.completed","usage":{"input_tokens":120,"cached_input_tokens":100,"output_tokens":30}}',
    ].join("\n");
    expect(parseCodexEvents(out)).toEqual({ text: '{"a":1}', usage: { inputTokens: 120, outputTokens: 30 }, error: null });
  });
  it("실패 이벤트의 메시지를 담는다", () => {
    const ev = parseCodexEvents('{"type":"error","message":"401 Unauthorized"}\r\n{"type":"turn.failed","error":{"message":"stream error"}}');
    expect(ev.text).toBeNull();
    expect(ev.error).toBe("stream error");
  });
});
