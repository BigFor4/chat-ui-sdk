import { describe, it, expect, vi } from "vitest";
import {
  ChatEngine,
  HistoryManager,
  summarizeConversationTitle,
} from "../../packages/chat-ui/src/core";
import { createMockEngine } from "../../playground/src/mock";
import type {
  ChatConfig,
  ChatMessage,
  Conversation,
} from "../../packages/chat-ui/src/types";
const first: ChatMessage = {
  id: "u",
  conversationId: "c",
  role: "user",
  content:
    "Xin chào, hãy giúp tôi lập bảng dự toán điện cho nhà ở. Tôi có bản vẽ đính kèm.",
  status: "completed",
  createdAt: new Date().toISOString(),
  attachments: [],
};
function fixture(title?: ChatConfig["conversationTitle"]) {
  const base = createMockEngine();
  const rename = vi.fn(async () => {});
  const engine = new ChatEngine({
    ...base.config,
    actions: {
      ...base.config.actions,
      renameConversation: rename,
      send: async () => {},
    },
    conversationTitle: title,
  });
  return {
    engine,
    rename,
    dispose: () => {
      engine.dispose();
      base.dispose();
    },
  };
}
describe("first-message conversation titles", () => {
  it("extracts a short topic, strips formatting and falls back to attachment names", () => {
    expect(summarizeConversationTitle(first)).toBe(
      "Lập bảng dự toán điện cho nhà ở",
    );
    expect(
      summarizeConversationTitle({
        ...first,
        content: "**Sửa lỗi upload ảnh**",
      }),
    ).toBe("Sửa lỗi upload ảnh");
    expect(
      Array.from(
        summarizeConversationTitle({ ...first, content: "word ".repeat(100) }),
      ).length,
    ).toBeLessThanOrEqual(65);
    expect(
      summarizeConversationTitle({
        ...first,
        content: "",
        attachments: [
          {
            id: "f",
            name: "drawing.pdf",
            type: "application/pdf",
            size: 10,
            status: "uploaded",
            progress: 100,
          },
        ],
      }),
    ).toBe("File: drawing.pdf");
  });
  it("saves the first topic to backend history once, preserves it on later messages and reload", async () => {
    const { engine, rename, dispose } = fixture();
    await engine.initialize();
    engine.draft.text = first.content;
    await engine.send();
    await vi.waitFor(() =>
      expect(engine.history.items[0].title).toBe(
        "Lập bảng dự toán điện cho nhà ở",
      ),
    );
    engine.draft.text = "Một chủ đề khác";
    await engine.send();
    expect(rename).toHaveBeenCalledTimes(1);
    await engine.history.list();
    expect(engine.history.items[0].title).toBe(
      "Lập bảng dự toán điện cho nhà ở",
    );
    dispose();
  });
  it("does not replace an existing manual title", async () => {
    const { engine, rename, dispose } = fixture();
    await engine.initialize();
    await engine.history.rename(engine.activeId, "Tên tôi chọn");
    engine.draft.text = first.content;
    await engine.send();
    expect(engine.history.items[0].title).toBe("Tên tôi chọn");
    expect(rename).toHaveBeenCalledTimes(1);
    dispose();
  });
  it("keeps a manual rename made while the backend summarizer is running", async () => {
    let resolveTitle!: (value: string) => void;
    const { engine, rename, dispose } = fixture(
      () =>
        new Promise((resolve) => {
          resolveTitle = resolve;
        }),
    );
    await engine.initialize();
    engine.draft.text = first.content;
    await engine.send();
    await engine.history.rename(engine.activeId, "Tên thủ công");
    resolveTitle("Tên từ AI");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.history.items[0].title).toBe("Tên thủ công");
    expect(rename).toHaveBeenCalledTimes(1);
    dispose();
  });
  it("uses the host summarizer without blocking a chat and isolates title failures", async () => {
    const { engine, rename, dispose } = fixture(
      async () => "Dự toán hệ thống điện",
    );
    await engine.initialize();
    rename.mockRejectedValueOnce(new Error("rename offline"));
    engine.draft.text = first.content;
    await engine.send();
    await vi.waitFor(() =>
      expect(engine.history.error).toContain("rename offline"),
    );
    expect(engine.messages.list(engine.activeId)[1].status).toBe("completed");
    dispose();
  });
  it("falls back locally if summarization fails and can disable automatic naming", async () => {
    const f = fixture(async () => {
      throw new Error("title service offline");
    });
    await f.engine.initialize();
    f.engine.draft.text = "Tính chi phí điện";
    await f.engine.send();
    await vi.waitFor(() =>
      expect(f.engine.history.items[0].title).toBe("Tính chi phí điện"),
    );
    f.dispose();
    const off = fixture(false);
    await off.engine.initialize();
    off.engine.draft.text = first.content;
    await off.engine.send();
    expect(off.rename).not.toHaveBeenCalled();
    off.dispose();
  });
  it("serializes a manual rename after an in-flight auto rename so it also wins on the backend", async () => {
    let finish!: (value?: void) => void;
    let stored = "New conversation";
    const provider = {
      list: async () => ({ items: [] }),
      load: async () => ({ items: [] }),
      create: async () => ({ id: "c", title: stored, updatedAt: "" }),
      delete: async () => {},
      rename: vi.fn(async (_id: string, title: string) => {
        if (title === "Automatic")
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
        stored = title;
      }),
    };
    const history = new HistoryManager(provider);
    history.items = [{ id: "c", title: stored, updatedAt: "" } as Conversation];
    const automatic = history.rename("c", "Automatic", 0);
    await vi.waitFor(() => expect(finish).toBeDefined());
    const manual = history.rename("c", "Manual");
    finish();
    await Promise.all([automatic, manual]);
    expect(stored).toBe("Manual");
    expect(history.items[0].title).toBe("Manual");
  });
});
