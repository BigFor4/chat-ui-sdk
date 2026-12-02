import { describe, it, expect, vi } from "vitest";
import {
  ChatEngine,
  CustomTransport,
  EventEmitter,
} from "../../packages/chat-ui/src/core";
import { createMockEngine } from "../../playground/src/mock";
import type {
  ChatTransport,
  ChatEvent,
  HistoryProvider,
} from "../../packages/chat-ui/src/types";
describe("live backend configuration", () => {
  it("cancels old generation, unsubscribes old events and preserves drafts when replacing transport", async () => {
    const base = createMockEngine(),
      events = new EventEmitter<ChatEvent>();
    let release!: () => void;
    const old: ChatTransport = {
      connect: async () => {},
      disconnect: vi.fn(),
      subscribe: events.subscribe,
      sendMessage: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    };
    const engine = new ChatEngine({ ...base.config, transport: old });
    await engine.initialize();
    engine.draft.text = "first";
    const pending = engine.send();
    await vi.waitFor(() => expect(release).toBeDefined());
    const assistant = engine.messages.list(engine.activeId)[1];
    engine.draft.text = "keep this draft";
    const next = new CustomTransport(async (p, _signal, emit) =>
      emit({
        type: "message.delta",
        conversationId: p.conversationId,
        messageId: p.assistantMessageId,
        delta: "new backend",
      }),
    );
    await engine.updateConfig({ transport: next });
    events.emit({
      type: "message.delta",
      conversationId: engine.activeId,
      messageId: assistant.id,
      delta: "stale",
    });
    release();
    await pending;
    expect(old.disconnect).toHaveBeenCalledOnce();
    expect(engine.messages.list(engine.activeId)[1]).toMatchObject({
      status: "cancelled",
      content: "",
    });
    expect(engine.draft.text).toBe("keep this draft");
    await engine.send();
    expect(engine.messages.list(engine.activeId).at(-1)?.content).toBe(
      "new backend",
    );
    engine.dispose();
    base.dispose();
  });
  it("ignores stale history results after swapping provider", async () => {
    const base = createMockEngine(),
      engine = new ChatEngine({
        ...base.config,
        transport: new CustomTransport(async () => {}),
      });
    await engine.initialize();
    const cid = engine.activeId;
    let finish!: (value: { items: never[] }) => void;
    const oldLoad = engine.select(cid);
    await oldLoad;
    vi.spyOn(engine.config.history, "load").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const stale = engine.select(cid);
    engine.draft.text = "draft survives";
    const fresh: HistoryProvider = {
      ...base.config.history,
      list: async () => ({
        items: [{ id: cid, title: "New backend history", updatedAt: "" }],
      }),
      load: async () => ({ items: [] }),
    };
    await engine.updateConfig({ history: fresh });
    finish({ items: [] });
    await stale;
    expect(engine.history.items[0].title).toBe("New backend history");
    expect(engine.draft.text).toBe("draft survives");
    engine.dispose();
    base.dispose();
  });
  it("discards late connection failures from superseded configuration", async () => {
    const base = createMockEngine(),
      engine = new ChatEngine(base.config);
    await engine.initialize();
    let reject!: (error: Error) => void;
    const slow = new CustomTransport(async () => {}, {
      connect: () =>
        new Promise((_resolve, rejectPromise) => {
          reject = rejectPromise;
        }),
    });
    const first = engine.updateConfig({ transport: slow });
    await vi.waitFor(() => expect(reject).toBeDefined());
    await engine.updateConfig({
      transport: new CustomTransport(async () => {}),
    });
    reject(new Error("old connection failed"));
    await first;
    expect(engine.error).toBeUndefined();
    expect(engine.connectionStatus).toBe("connected");
    engine.dispose();
  });
  it("rejects an unsafe replacement before disconnecting the current connection", async () => {
    const engine = createMockEngine();
    await engine.initialize();
    const original = engine.config.transport;
    await expect(
      engine.updateBackend({
        api: { baseUrl: "https://project.test" },
        endpoints: { sendMessage: "https://other.test/send" },
        parseEvents: () => [],
      }),
    ).rejects.toThrow();
    expect(engine.config.transport).toBe(original);
    engine.dispose();
  });
});
