import { describe, expect, it, vi } from "vitest";
import { ChatEngine } from "../../packages/chat-ui/src/core";
import type { ChatMessage } from "../../packages/chat-ui/src/types";
const message = (cid: string): ChatMessage => ({
  id: cid,
  conversationId: cid,
  role: "user",
  content: cid,
  createdAt: "",
  status: "completed",
  attachments: [],
});
describe("history interaction", () => {
  it("reuses an empty conversation and guards concurrent creation", async () => {
    let finish!: (value: { id: string; title: string }) => void;
    const createConversation = vi.fn(
      () =>
        new Promise<{ id: string; title: string }>((resolve) => {
          finish = resolve;
        }),
    );
    const e = new ChatEngine({
      optimistic: true,
      actions: { createConversation },
    });
    const first = e.create("First");
    await e.create("Duplicate");
    expect(createConversation).toHaveBeenCalledTimes(1);
    finish({ id: "first", title: "First" });
    await first;
    await e.create();
    expect(createConversation).toHaveBeenCalledTimes(1);
    e.dispose();
  });
  it("does not treat unloaded named history as an empty conversation", async () => {
    const createConversation = vi.fn(() => ({
      id: "new",
      title: "New conversation",
    }));
    const e = new ChatEngine({
      data: { conversations: [{ id: "old", title: "New conversation" }] },
      actions: { createConversation },
    });
    await e.create();
    expect(createConversation).toHaveBeenCalledOnce();
    e.dispose();
  });
  it("allows another conversation after a first message, retaining its draft", async () => {
    let count = 0;
    const e = new ChatEngine({
      optimistic: true,
      actions: {
        createConversation: (title) => ({ id: String(++count), title }),
        send: () => {},
      },
    });
    await e.initialize();
    e.draft.text = "first message";
    await e.send();
    e.draft.text = "draft one";
    await e.create();
    expect(count).toBe(2);
    expect(e.draft.text).toBe("");
    await e.select("1");
    expect(e.draft.text).toBe("draft one");
    e.dispose();
  });
  it("waits for selected history, ignores obsolete results and clears loading after failure", async () => {
    const pending = new Map<string, (messages: ChatMessage[]) => void>();
    const e = new ChatEngine({
      data: {
        conversations: [
          { id: "a", title: "A" },
          { id: "b", title: "B" },
        ],
      },
      actions: {
        selectConversation: (cid) =>
          new Promise<ChatMessage[]>((resolve) => pending.set(cid, resolve)),
      },
    });
    const a = e.select("a");
    expect(e.selectingId).toBe("a");
    const b = e.select("b");
    pending.get("b")!([message("b")]);
    await b;
    pending.get("a")!([message("a")]);
    await a;
    expect(e.activeId).toBe("b");
    expect(e.messages.list("b")).toHaveLength(1);
    expect(e.selectingId).toBeUndefined();
    await e.updateConfig({
      actions: {
        selectConversation: async () => {
          throw new Error("Unable to load");
        },
      },
    });
    await e.select("a");
    expect(e.error).toBe("Unable to load");
    expect(e.selectingId).toBeUndefined();
    e.dispose();
  });
});
