import { afterEach, describe, it, expect, vi } from "vitest";
import { ChatEngine } from "../../packages/chat-ui/src/core";
import type {
  ChatConfig,
  ChatData,
  ChatMessage,
} from "../../packages/chat-ui/src/types";
const conversation = { id: "c", title: "Host conversation", updatedAt: "" };
const message: ChatMessage = {
  id: "m",
  conversationId: "c",
  role: "assistant",
  content: "Provided by host",
  status: "completed",
  createdAt: new Date().toISOString(),
  attachments: [],
};
const data: ChatData = {
  conversations: [conversation],
  messages: [message],
  activeConversationId: "c",
};
afterEach(() => vi.unstubAllGlobals());
describe("data-only SDK boundary", () => {
  it("renders and updates supplied messages/history without any network primitive", async () => {
    const forbidden = vi.fn(() => {
      throw new Error("Unexpected network operation");
    });
    for (const name of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest"])
      vi.stubGlobal(name, forbidden);
    const e = new ChatEngine({ data });
    await e.initialize();
    expect(e.history.items[0].title).toBe("Host conversation");
    expect(e.messages.list("c")[0].content).toBe("Provided by host");
    e.updateData({
      messages: [{ ...message, content: "New supplied snapshot" }],
    });
    expect(e.messages.list("c")[0].content).toBe("New supplied snapshot");
    expect(forbidden).not.toHaveBeenCalled();
    e.dispose();
  });
  it("rejects credential/connection configuration before retaining it", async () => {
    for (const key of [
      "api",
      "apiKey",
      "url",
      "backend",
      "endpoints",
      "transport",
      "tokenProvider",
    ]) {
      expect(
        () => new ChatEngine({ [key]: "private" } as unknown as ChatConfig),
      ).toThrow("Connection configuration");
    }
    const e = new ChatEngine({ data });
    await expect(
      e.updateConfig({
        backend: { apiKey: "private" },
      } as unknown as ChatConfig),
    ).rejects.toThrow("Connection configuration");
    expect("backend" in e.config).toBe(false);
    e.dispose();
  });
  it("notifies send with local files, then waits for host-supplied message data", async () => {
    const send = vi.fn();
    const e = new ChatEngine({
      data: { ...data, messages: [] },
      actions: { send },
    });
    e.draft.text = "Question";
    await e.addFiles([new File(["bytes"], "note.txt", { type: "text/plain" })]);
    await e.send();
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toMatchObject({
      content: "Question",
      conversationId: "c",
    });
    expect(send.mock.calls[0][0].attachments[0].file).toBeInstanceOf(File);
    expect(e.messages.list("c")).toEqual([]);
    e.updateData({ messages: [message] });
    expect(e.messages.list("c")[0].content).toBe("Provided by host");
    e.dispose();
  });
  it("preserves drafts and host-owned conversation state on live updates", async () => {
    const e = new ChatEngine({ data });
    e.draft.text = "draft c";
    e.updateData({
      conversations: [conversation, { id: "d", title: "Other", updatedAt: "" }],
      activeConversationId: "d",
      messages: [],
    });
    e.draft.text = "draft d";
    e.updateData({ activeConversationId: "c", messages: [message] });
    expect(e.draft.text).toBe("draft c");
    const renamed = vi.fn();
    await e.updateConfig({ actions: { renameConversation: renamed } });
    await e.history.rename("c", "Requested title");
    expect(renamed).toHaveBeenCalledWith("c", "Requested title");
    expect(e.history.items[0].title).toBe("Host conversation");
    e.updateData({
      conversations: [{ ...conversation, title: "Accepted host title" }],
    });
    expect(e.history.items[0].title).toBe("Accepted host title");
    e.dispose();
  });
  it("ignores late results after callbacks are replaced", async () => {
    let release!: (value: ChatMessage) => void;
    const send = vi.fn(
      () =>
        new Promise<ChatMessage>((resolve) => {
          release = resolve;
        }),
    );
    const e = new ChatEngine({
      data: { ...data, messages: [] },
      actions: { send },
    });
    e.draft.text = "one";
    const old = e.send();
    await vi.waitFor(() => expect(release).toBeDefined());
    e.draft.text = "keep draft";
    await e.updateConfig({ actions: { send: async () => {} } });
    release(message);
    await old;
    expect(e.messages.list("c")).toEqual([]);
    expect(e.draft.text).toBe("keep draft");
    e.dispose();
  });
  it("supports streamed data and stop callbacks without a transport", async () => {
    const stop = vi.fn();
    const e = new ChatEngine({
      data: { ...data, messages: [{ ...message, status: "streaming" }] },
      actions: { stop },
    });
    expect(e.busy).toBe(true);
    e.receive({
      type: "message.delta",
      conversationId: "c",
      messageId: "m",
      delta: " token",
    });
    expect(e.messages.list("c")[0].content).toBe("Provided by host token");
    e.stop();
    e.receive({
      type: "message.delta",
      conversationId: "c",
      messageId: "m",
      delta: " late",
    });
    expect(e.messages.list("c")[0].status).toBe("cancelled");
    expect(e.messages.list("c")[0].content).not.toContain("late");
    expect(stop).toHaveBeenCalledWith("c");
    e.dispose();
  });
  it("restores the draft when a host send callback fails", async () => {
    const e = new ChatEngine({
      data: { ...data, messages: [] },
      actions: {
        send: async () => {
          throw new Error("Host error");
        },
      },
    });
    e.draft.text = "preserve me";
    await e.send();
    expect(e.error).toBe("Host error");
    expect(e.draft.text).toBe("preserve me");
    e.dispose();
  });
});
it("disposes only SDK-owned preview URLs, including files handed off to the host", async () => {
  const { UploadManager } = await import("../../packages/chat-ui/src/core");
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:owned"),
    revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const uploads = new UploadManager(undefined);
  uploads.prepare(new File(["image"], "image.png", { type: "image/png" }));
  uploads.release({
    id: "host",
    name: "host.png",
    type: "image/png",
    size: 1,
    status: "uploaded",
    progress: 100,
    previewUrl: "blob:host-owned",
  });
  expect(revoke).not.toHaveBeenCalled();
  uploads.dispose();
  expect(revoke).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledWith("blob:owned");
  create.mockRestore();
  revoke.mockRestore();
});
