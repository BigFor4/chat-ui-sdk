import { withAbort } from "./async";
import { SSEParser, type AssistantStreamEvent } from "./protocol";
import type { AssistantOptions } from "./types";

const EVENTS = [
  "message_start",
  "text_delta",
  "tool_request",
  "message_end",
  "error",
  "activity",
  "usage",
  "progress",
  "status",
  "conversation_title",
];
/** How long a dropped stream keeps trying to reattach to its run. */
const RESUME_WINDOW_MS = 30000;

/** What one run's stream has seen so far, shared across reconnects. */
export interface StreamState {
  runId?: string;
  lastSeq: number;
  received: boolean;
  ended: boolean;
  /** Set when the server reported an error or the event handler threw: never reconnect then. */
  fatal?: boolean;
}

export type StreamEventHandler = (
  event: AssistantStreamEvent,
  /** True on a reattached stream (GET /runs/:id/events): page actions are never run from it. */
  resumed: boolean,
) => void | Promise<void>;

function interrupted<T>(error: T): T {
  if (error && typeof error === "object")
    Object.assign(error, { interrupted: true });
  return error;
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const aborted = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", aborted);
      resolve();
    }, ms);
    signal.addEventListener("abort", aborted, { once: true });
  });
}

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
  runsPath(runId: string, action: string) {
    return (
      this.options.endpoint.replace(/\/chat\/?$/, "") +
      "/runs/" +
      encodeURIComponent(runId) +
      "/" +
      action
    );
  }
  /**
   * Sends a message and streams its run. If the connection drops after the run started, the stream
   * reattaches to the same run (GET /runs/:id/events?after=N) instead of sending the message again.
   */
  async stream(
    body: unknown,
    signal: AbortSignal,
    onEvent: StreamEventHandler,
  ) {
    const state: StreamState = { lastSeq: 0, received: false, ended: false };
    for (let attempt = 0; ; attempt++) {
      try {
        await this.read(
          this.options.endpoint,
          { method: "POST", body: JSON.stringify(body) },
          signal,
          state,
          onEvent,
        );
        return;
      } catch (error) {
        if (signal.aborted || state.fatal) throw interrupted(error);
        if (state.received) {
          // A run that never said who it is cannot be found again; never send the message twice.
          if (!state.runId) throw interrupted(error);
          return this.resume(state, signal, onEvent, 500);
        }
        // Before any event only a network failure is retried: the request may not have reached the server.
        if (attempt >= 2 || !(error instanceof TypeError))
          throw error instanceof TypeError ? interrupted(error) : error;
        await pause(300 * 2 ** attempt, signal);
      }
    }
  }
  /** Follows a run that is already going (another tab, or after a reload): replays events after `after`. */
  follow(
    runId: string,
    after: number,
    signal: AbortSignal,
    onEvent: StreamEventHandler,
  ) {
    return this.resume(
      { runId, lastSeq: after, received: false, ended: false },
      signal,
      onEvent,
      0,
    );
  }
  private async resume(
    state: StreamState,
    signal: AbortSignal,
    onEvent: StreamEventHandler,
    firstDelay: number,
  ) {
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
      await pause(
        attempt ? Math.min(500 * 2 ** attempt, 5000) : firstDelay,
        signal,
      );
      try {
        await this.read(
          `${this.runsPath(state.runId!, "events")}?after=${state.lastSeq}`,
          { method: "GET" },
          signal,
          state,
          onEvent,
          true,
        );
        return;
      } catch (error) {
        if (signal.aborted || state.fatal) throw interrupted(error);
        const status = (error as { status?: number }).status;
        // 404: the run ended more than a minute ago or the server restarted; the saved message is the answer.
        if (status === 404)
          throw Object.assign(
            new Error("The response is no longer streaming. Reloading it."),
            { interrupted: true, runGone: true, status },
          );
        if (
          (status && status < 500 && status !== 429) ||
          Date.now() - started > RESUME_WINDOW_MS
        )
          throw interrupted(error);
      }
    }
  }
  private async read(
    path: string,
    init: RequestInit,
    signal: AbortSignal,
    state: StreamState,
    onEvent: StreamEventHandler,
    resumed = false,
  ) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => controller.abort(new Error("Stream timed out")),
        120000,
      );
    };
    try {
      reset();
      const response = await this.request(path, {
        ...init,
        signal: controller.signal,
      });
      if (
        !response.headers.get("content-type")?.includes("text/event-stream") ||
        !response.body
      )
        throw new Error("Expected an SSE response");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      const queue: AssistantStreamEvent[] = [];
      const parser = new SSEParser(({ data }) => {
        if (data === "[DONE]") return;
        const event = JSON.parse(data) as AssistantStreamEvent;
        if (EVENTS.includes(event.type)) queue.push(event);
      });
      try {
        while (true) {
          controller.signal.throwIfAborted();
          const { value, done } = await reader.read();
          reset();
          parser.feed(decoder.decode(value, { stream: !done }));
          for (const event of queue.splice(0)) {
            controller.signal.throwIfAborted();
            // A reconnect may resend events this stream already handled.
            if (typeof event.seq === "number") {
              if (event.seq <= state.lastSeq) continue;
              state.lastSeq = event.seq;
            }
            state.received = true;
            if (event.type === "message_start") state.runId = event.runId;
            try {
              await onEvent(event, resumed);
            } catch (error) {
              state.fatal = true;
              throw error;
            }
            if (event.type === "error") {
              state.fatal = true;
              throw new Error(event.message);
            }
            if (event.type === "message_end") state.ended = true;
          }
          if (done) break;
        }
        parser.finish();
        if (!state.ended)
          throw new Error("Connection interrupted before message_end");
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
}
