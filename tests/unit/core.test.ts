import { describe, it, expect, vi } from "vitest";
import {
  ChatEngine,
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
describe("ChatEngine callbacks", () => {
  it("keeps drafts and streamed history when switching conversations", async () => {
    const e = createMockEngine();
    await e.initialize();
    const first = e.activeId;
    e.draft.text = "Initial message";
    await e.send();
    e.draft.text = "retained";
    await e.create();
    const second = e.activeId;
    expect(e.draft.text).toBe("");
    await e.select(first);
    expect(e.draft.text).toBe("retained");
    await e.send();
    expect(e.messages.list(first).map((m) => m.status)).toEqual(
      Array(4).fill("completed"),
    );
    await e.select(second);
    await e.select(first);
    expect(e.messages.list(first)[1].content).toContain("Message received");
    e.dispose();
  });
  it("stops and ignores delayed host events", async () => {
    const e = createMockEngine();
    await e.initialize();
    e.draft.text = "hello";
    const pending = e.send();
    await new Promise((r) => setTimeout(r, 65));
    e.stop();
    await pending;
    expect(e.messages.list(e.activeId)[1].status).toBe("cancelled");
    expect(e.busy).toBe(false);
    e.dispose();
  });
  it("reports callback errors and retries without duplicating user messages", async () => {
    let fail = true;
    const base = createMockEngine();
    const e = new ChatEngine({
      ...base.config,
      actions: {
        ...base.config.actions,
        send: async (p, { emit }) => {
          if (fail) throw new Error("offline");
          emit({
            type: "message.delta",
            conversationId: p.conversationId,
            messageId: p.assistantMessageId,
            delta: "recovered",
          });
        },
      },
    });
    await e.initialize();
    e.draft.text = "retry";
    await e.send();
    expect(e.messages.list(e.activeId)[1].status).toBe("failed");
    fail = false;
    await e.retry(e.messages.list(e.activeId)[1].id);
    expect(e.messages.list(e.activeId)).toHaveLength(2);
    expect(e.messages.list(e.activeId)[1]).toMatchObject({
      content: "recovered",
      status: "completed",
    });
    e.dispose();
    base.dispose();
  });
  it("preserves edits made during an upload callback", async () => {
    let finish!: (value: { id: string }) => void;
    const base = createMockEngine();
    const e = new ChatEngine({
      ...base.config,
      actions: {
        ...base.config.actions,
        send: async () => {},
        upload: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      },
    });
    await e.initialize();
    e.draft.text = "original";
    await e.addFiles([new File(["one"], "one.txt", { type: "text/plain" })]);
    const pending = e.send();
    await Promise.resolve();
    e.draft.text = "next draft";
    await e.addFiles([new File(["two"], "two.txt", { type: "text/plain" })]);
    finish({ id: "uploaded" });
    await pending;
    expect(e.messages.list(e.activeId)[0].content).toBe("original");
    expect(e.draft.text).toBe("next draft");
    expect(e.draft.attachments.map((a) => a.name)).toEqual(["two.txt"]);
    e.dispose();
    base.dispose();
  });
});
