import { describe, it, expect, vi } from "vitest";
import {
  ChatEngine,
  CustomTransport,
  HistoryManager,
  MessageManager,
  UploadManager,
  ClipboardManager,
} from "../../packages/chat-ui/src/core";
import { createMockEngine } from "../../playground/src/mock";
import type {
  ChatMessage,
  HistoryProvider,
} from "../../packages/chat-ui/src/types";
const message: ChatMessage = {
  id: "a",
  conversationId: "c",
  role: "assistant",
  content: "",
  status: "pending",
  createdAt: new Date().toISOString(),
  attachments: [],
};
describe("MessageManager", () => {
  it("accumulates tokens and rejects late events", () => {
    const m = new MessageManager();
    m.add(message);
    m.apply({
      type: "message.delta",
      conversationId: "c",
      messageId: "a",
      delta: "one",
    });
    m.apply({ type: "message.cancelled", conversationId: "c", messageId: "a" });
    m.apply({
      type: "message.delta",
      conversationId: "c",
      messageId: "a",
      delta: "late",
    });
    expect(m.list("c")[0]).toMatchObject({
      content: "one",
      status: "cancelled",
    });
    m.add({ ...message, content: "replacement" });
    expect(m.list("c")).toHaveLength(1);
  });
});
describe("HistoryManager", () => {
  it("paginates, deduplicates and isolates drafts", async () => {
    const provider: HistoryProvider = {
      list: vi
        .fn()
        .mockResolvedValueOnce({
          items: [{ id: "a", title: "A" }],
          cursor: "next",
        })
        .mockResolvedValueOnce({
          items: [
            { id: "a", title: "Updated" },
            { id: "b", title: "B" },
          ],
        }),
      load: vi.fn(),
      create: vi.fn(),
      rename: vi.fn(),
      delete: vi.fn(),
    };
    const h = new HistoryManager(provider);
    await h.list();
    await h.list(true);
    expect(provider.list).toHaveBeenLastCalledWith("next");
    expect(h.items).toHaveLength(2);
    h.draft("a").text = "draft";
    expect(h.draft("b").text).toBe("");
    await h.rename("a", "Renamed");
    expect(h.items[0].title).toBe("Renamed");
    await h.delete("a");
    expect(h.items).toHaveLength(1);
  });
  it("exposes backend errors", async () => {
    const engine = createMockEngine();
    vi.spyOn(engine.history.provider, "list").mockRejectedValue(
      new Error("offline"),
    );
    await expect(engine.history.list()).rejects.toThrow("offline");
    expect(engine.history.error).toBe("offline");
    engine.dispose();
  });
});
describe("UploadManager", () => {
  it("validates size and MIME then reports failure and retry", async () => {
    const handler = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockImplementationOnce(async (_file, _signal, progress) => {
        progress(50);
        return { id: "remote", url: "https://example.com/file" };
      });
    const uploads = new UploadManager(handler, 10, ["text/*"]);
    expect(() =>
      uploads.prepare(
        new File(["long long long"], "big.txt", { type: "text/plain" }),
      ),
    ).toThrow("exceeds");
    expect(() =>
      uploads.prepare(
        new File(["a"], "bad.exe", { type: "application/x-msdownload" }),
      ),
    ).toThrow("Unsupported");
    const attachment = uploads.prepare(
      new File(["ok"], "ok.txt", { type: "text/plain" }),
    );
    await uploads.upload(attachment, () => {});
    expect(attachment.status).toBe("failed");
    await uploads.upload(attachment, () => {});
    expect(attachment).toMatchObject({
      id: "remote",
      progress: 100,
      status: "uploaded",
    });
  });
});
describe("ClipboardManager", () => {
  it("extracts multiple image clipboard files", () => {
    const files = [
      new File(["a"], "a.png", { type: "image/png" }),
      new File(["b"], "b.png", { type: "image/png" }),
    ];
    expect(
      ClipboardManager.files({ files } as unknown as DataTransfer),
    ).toEqual(files);
  });
});
describe("ChatEngine", () => {
  it("keeps drafts on switch, streams and stores history", async () => {
    const engine = createMockEngine();
    await engine.initialize();
    const first = engine.activeId;
    engine.draft.text = "retained";
    await engine.create();
    const second = engine.activeId;
    expect(engine.draft.text).toBe("");
    await engine.select(first);
    expect(engine.draft.text).toBe("retained");
    await engine.send();
    expect(engine.messages.list(first).map((m) => m.status)).toEqual([
      "completed",
      "completed",
    ]);
    await engine.select(second);
    await engine.select(first);
    expect(engine.messages.list(first)[1].content).toContain(
      "Message received",
    );
    engine.dispose();
  });
  it("stops and ignores late tokens", async () => {
    const engine = createMockEngine();
    await engine.initialize();
    engine.draft.text = "hello";
    const pending = engine.send();
    await new Promise((r) => setTimeout(r, 65));
    engine.stop();
    await pending;
    const assistant = engine.messages.list(engine.activeId)[1];
    expect(assistant.status).toBe("cancelled");
    expect(engine.busy).toBe(false);
    engine.dispose();
  });
  it("surfaces transport errors and retries without duplicating user message", async () => {
    let fail = true;
    const engine = createMockEngine();
    const transport = new CustomTransport(async (p, _signal, emit) => {
      if (fail) throw new Error("offline");
      emit({
        type: "message.delta",
        conversationId: p.conversationId,
        messageId: p.assistantMessageId,
        delta: "recovered",
      });
    });
    const test = new ChatEngine({ ...engine.config, transport });
    await test.initialize();
    test.draft.text = "retry";
    await test.send();
    expect(test.messages.list(test.activeId)[1].status).toBe("failed");
    fail = false;
    await test.retry(test.messages.list(test.activeId)[1].id);
    expect(test.messages.list(test.activeId)).toHaveLength(2);
    expect(test.messages.list(test.activeId)[1]).toMatchObject({
      content: "recovered",
      status: "completed",
    });
    test.dispose();
    engine.dispose();
  });
});
it("preserves edits and new attachments made while an upload is pending", async () => {
  let finish: ((value: { id: string }) => void) | undefined;
  const base = createMockEngine();
  const transport = new CustomTransport(async () => {});
  const engine = new ChatEngine({
    ...base.config,
    transport,
    upload: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  await engine.initialize();
  engine.draft.text = "original";
  await engine.addFiles([new File(["one"], "one.txt", { type: "text/plain" })]);
  const pending = engine.send();
  await Promise.resolve();
  engine.draft.text = "next draft";
  await engine.addFiles([new File(["two"], "two.txt", { type: "text/plain" })]);
  finish!({ id: "uploaded-one" });
  await pending;
  expect(engine.messages.list(engine.activeId)[0].content).toBe("original");
  expect(engine.draft.text).toBe("next draft");
  expect(engine.draft.attachments.map((a) => a.name)).toEqual(["two.txt"]);
  engine.dispose();
  base.dispose();
});
