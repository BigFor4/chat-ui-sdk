import { describe, it, expect, vi, afterEach } from "vitest";
import { SSEParser } from "../../packages/chat-ui/src/assistant/protocol";
import { AssistantTransport } from "../../packages/chat-ui/src/assistant/transport";
import { routeAllowed } from "../../packages/chat-ui/src/assistant/snapshot";
afterEach(() => vi.unstubAllGlobals());
describe("SSE framing", () => {
  it("parses every possible chunk split including CRLF, comments and multiline data", () => {
    const wire =
      ': ping\r\nevent: text_delta\r\ndata: first\r\ndata: second\r\n\r\ndata: {"type":"message_end"}\n\n';
    for (let split = 0; split <= wire.length; split++) {
      const events: unknown[] = [],
        parser = new SSEParser((e) => events.push(e));
      parser.feed(wire.slice(0, split));
      parser.feed(wire.slice(split));
      parser.finish();
      expect(events).toEqual([
        { event: "text_delta", data: "first\nsecond" },
        { event: "message", data: '{"type":"message_end"}' },
      ]);
    }
  });
  it("does not dispatch truncated events or unbounded input", () => {
    const emit = vi.fn(),
      parser = new SSEParser(emit);
    parser.feed("data: partial");
    parser.finish();
    expect(emit).not.toHaveBeenCalled();
    expect(() => parser.feed("x".repeat(1024 * 1024 + 1))).toThrow("limit");
  });
});
describe("fetch stream", () => {
  const options = {
    endpoint: "/api/ai/chat",
    getAuthToken: () => "session-token",
  };
  it("decodes byte-fragmented UTF-8, sends credentials/body and observes message_end", async () => {
    const bytes = new TextEncoder().encode(
      'data: {"type":"text_delta","text":"Tiếng Việt ✦"}\r\n\r\ndata: {"type":"message_end","status":"completed"}\n\n',
    );
    const fetcher = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              for (const b of bytes) c.enqueue(new Uint8Array([b]));
              c.close();
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    const received: unknown[] = [];
    await new AssistantTransport(options).stream(
      { content: "hello" },
      new AbortController().signal,
      (e) => {
        received.push(e);
      },
    );
    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({ text: "Tiếng Việt ✦" });
    const init = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect((init[1].headers as Headers).get("Authorization")).toBe(
      "Bearer session-token",
    );
    expect(init[1].credentials).toBe("same-origin");
    expect(init[1].method).toBe("POST");
  });
  it("never replays after a partial response", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response('data: {"type":"text_delta","text":"partial"}\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      new AssistantTransport(options).stream(
        {},
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow("interrupted");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("aborts between events before a tool can execute", async () => {
    const controller = new AbortController(),
      events: string[] = [];
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          'data: {"type":"text_delta","text":"x"}\n\ndata: {"type":"tool_request","runId":"r","tool":{"id":"t","name":"click","input":{"id":"a"}}}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    await expect(
      new AssistantTransport(options).stream({}, controller.signal, (e) => {
        events.push(e.type);
        controller.abort();
      }),
    ).rejects.toThrow();
    expect(events).toEqual(["text_delta"]);
  });
  it("retries an initial network error a bounded number of times", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("network"));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      new AssistantTransport(options).stream(
        {},
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow("network");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
it("route globs escape regular expressions and give deny precedence", () => {
  expect(
    routeAllowed("/admin/users", {
      routes: { allow: ["/*"], deny: ["/admin/*"] },
    }),
  ).toBe(false);
  expect(
    routeAllowed("/projects/1", { routes: { allow: ["/projects/*"] } }),
  ).toBe(true);
  expect(
    routeAllowed("/projectsX1", { routes: { allow: ["/projects.1"] } }),
  ).toBe(false);
});

it("abort releases a pending host auth callback", async () => {
  const controller = new AbortController();
  const transport = new AssistantTransport({
    endpoint: "/chat",
    getAuthToken: () => new Promise<string>(() => {}),
  });
  const pending = transport.stream({}, controller.signal, () => {});
  controller.abort(new Error("Stopped"));
  await expect(pending).rejects.toThrow("Stopped");
});
