import { withAbort } from "./async";
import { SSEParser, type AssistantStreamEvent } from "./protocol";
import type { AssistantOptions } from "./types";
export class AssistantTransport {
  constructor(readonly options: AssistantOptions) {}
  async request(path: string, init: RequestInit = {}) {
    const token = await withAbort(
      Promise.resolve(this.options.getAuthToken?.()),
      init.signal ?? undefined,
    );
    const headers = new Headers(init.headers);
    if (!(init.body instanceof FormData))
      headers.set("Content-Type", "application/json");
    headers.set("X-AI-Request", "1");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(path, {
      ...init,
      headers,
      credentials: this.options.credentials ?? "same-origin",
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw Object.assign(
        new Error(body.message ?? `Request failed (${response.status})`),
        { status: response.status },
      );
    }
    return response;
  }
  async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (
      await this.request(path, {
        ...init,
        signal: AbortSignal.any([
          ...(init?.signal ? [init.signal] : []),
          AbortSignal.timeout(30000),
        ]),
      })
    ).json();
  }
  async stream(
    body: unknown,
    signal: AbortSignal,
    onEvent: (event: AssistantStreamEvent) => void | Promise<void>,
  ) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => controller.abort(new Error("Stream timed out")),
        120000,
      );
    };
    let received = false,
      ended = false;
    try {
      for (let attempt = 0; ; attempt++) {
        reset();
        try {
          const response = await this.request(this.options.endpoint, {
            method: "POST",
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          if (
            !response.headers
              .get("content-type")
              ?.includes("text/event-stream") ||
            !response.body
          )
            throw new Error("Expected an SSE response");
          const reader = response.body.getReader(),
            decoder = new TextDecoder();
          const queue: AssistantStreamEvent[] = [];
          const parser = new SSEParser(({ data }) => {
            if (data === "[DONE]") return;
            const event = JSON.parse(data) as AssistantStreamEvent;
            if (
              ![
                "message_start",
                "text_delta",
                "tool_request",
                "message_end",
                "error",
                "activity",
                "usage",
              ].includes(event.type)
            )
              return;
            received = true;
            queue.push(event);
          });
          try {
            while (true) {
              controller.signal.throwIfAborted();
              const { value, done } = await reader.read();
              reset();
              parser.feed(decoder.decode(value, { stream: !done }));
              for (const event of queue.splice(0)) {
                controller.signal.throwIfAborted();
                await onEvent(event);
                if (event.type === "error") throw new Error(event.message);
                if (event.type === "message_end") ended = true;
              }
              if (done) break;
            }
            parser.finish();
            if (!ended)
              throw new Error("Connection interrupted before message_end");
            return;
          } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
          }
        } catch (error) {
          // Never replay a stream or a tool after any protocol event was received.
          if (
            error instanceof Error &&
            (error instanceof TypeError ||
              controller.signal.aborted ||
              error.message.includes("Connection interrupted"))
          )
            Object.assign(error, { interrupted: true });
          if (
            received ||
            attempt >= 2 ||
            controller.signal.aborted ||
            !(error instanceof TypeError)
          )
            throw error;
          await new Promise<void>((resolve, reject) => {
            const aborted = () => {
              clearTimeout(delay);
              reject(controller.signal.reason);
            };
            const delay = setTimeout(
              () => {
                controller.signal.removeEventListener("abort", aborted);
                resolve();
              },
              300 * 2 ** attempt,
            );
            controller.signal.addEventListener("abort", aborted, {
              once: true,
            });
          });
        }
      }
    } finally {
      clearTimeout(timer!);
      signal.removeEventListener("abort", abort);
    }
  }
}
