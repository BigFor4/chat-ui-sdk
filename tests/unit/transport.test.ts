import { afterEach, describe, it, expect, vi } from "vitest";
import {
  BackendClient,
  HttpTransport,
  SseTransport,
  WebSocketTransport,
} from "../../packages/chat-ui/src/core";
import type {
  BackendConfig,
  ChatEvent,
  SendMessagePayload,
} from "../../packages/chat-ui/src/types";
const payload: SendMessagePayload = {
  requestId: "r",
  conversationId: "c",
  userMessageId: "u",
  assistantMessageId: "a",
  content: "hello",
  attachments: [],
};
const config: BackendConfig = {
  api: {
    baseUrl: "https://example.com",
    tokenProvider: async () => "dynamic-token",
  },
  endpoints: { sendMessage: "/send" },
  retry: { attempts: 1, delayMs: 1 },
  parseEvents: (data) => data as ChatEvent[],
};
afterEach(() => vi.unstubAllGlobals());
describe("HTTP security and retries", () => {
  it("rejects cross-origin endpoints before retrieving credentials", async () => {
    const token = vi.fn();
    const client = new BackendClient({
      ...config,
      api: { ...config.api, tokenProvider: token },
    });
    await expect(client.request("https://other.example/send")).rejects.toThrow(
      "Cross-origin",
    );
    expect(token).not.toHaveBeenCalled();
  });
  it("sends auth, idempotency key, retry and custom parser output", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(
        Response.json([
          {
            type: "message.delta",
            conversationId: "c",
            messageId: "a",
            delta: "hello",
          },
        ]),
      );
    vi.stubGlobal("fetch", fetch);
    const transport = new HttpTransport(new BackendClient(config));
    const listener = vi.fn();
    transport.subscribe(listener);
    await transport.sendMessage(payload, new AbortController().signal);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1].redirect).toBe("error");
    expect(fetch.mock.calls[1][1].headers.get("Authorization")).toBe(
      "Bearer dynamic-token",
    );
    expect(fetch.mock.calls[1][1].headers.get("Idempotency-Key")).toBe("r");
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ delta: "hello" }),
    );
  });
  it("does not retry unauthorized or aborted requests", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    vi.stubGlobal("fetch", fetch);
    await expect(
      new BackendClient(config).request("/send", {}, true),
    ).rejects.toThrow("401");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
describe("SSE", () => {
  it("parses split UTF-8 and CRLF records", async () => {
    const data = JSON.stringify([
      {
        type: "message.delta",
        conversationId: "c",
        messageId: "a",
        delta: "Xin chào",
      },
    ]);
    const bytes = new TextEncoder().encode(
      `: comment\r\ndata: ${data}\r\n\r\n`,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start(controller) {
              for (let i = 0; i < bytes.length; i += 3)
                controller.enqueue(bytes.slice(i, i + 3));
              controller.close();
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      ),
    );
    const transport = new SseTransport(new BackendClient(config)),
      listener = vi.fn();
    transport.subscribe(listener);
    await transport.sendMessage(payload, new AbortController().signal);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ delta: "Xin chào" }),
    );
  });
  it("rejects malformed events", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("data: bad\n\n", {
          headers: { "Content-Type": "text/event-stream" },
        }),
      ),
    );
    await expect(
      new SseTransport(new BackendClient(config)).sendMessage(
        payload,
        new AbortController().signal,
      ),
    ).rejects.toThrow();
  });
});
describe("WebSocket", () => {
  it("waits for complete, emits events and sends stop", async () => {
    class Socket {
      static OPEN = 1;
      readyState = 1;
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;
      onclose?: () => void;
      onerror?: () => void;
      sent: string[] = [];
      static instance: Socket;
      constructor() {
        Socket.instance = this;
        setTimeout(() => this.onopen?.(), 0);
      }
      send(value: string) {
        this.sent.push(value);
      }
      close() {
        this.readyState = 3;
        this.onclose?.();
      }
    }
    vi.stubGlobal("WebSocket", Socket);
    const t = new WebSocketTransport({
      url: "wss://example.com",
      parse: (data) => data as ChatEvent[],
      reconnect: { attempts: 0, delayMs: 0 },
    });
    await t.connect();
    const promise = t.sendMessage(payload, new AbortController().signal);
    await new Promise((r) => setTimeout(r, 5));
    expect(Socket.instance.sent[0]).toContain("message.send");
    Socket.instance.onmessage?.({
      data: JSON.stringify([
        { type: "message.completed", conversationId: "c", messageId: "a" },
      ]),
    });
    await promise;
    await t.stopMessage("c");
    expect(Socket.instance.sent[1]).toContain("message.stop");
    t.disconnect();
  });
});
