import type { SendMessagePayload } from "../types";
import { HttpTransport } from "./HttpTransport";
export class SseTransport extends HttpTransport {
  async sendMessage(
    payload: SendMessagePayload,
    signal: AbortSignal,
  ): Promise<void> {
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    const timer = setTimeout(abort, this.client.config.timeout ?? 120000);
    try {
      const response = await this.client.request(
        this.client.config.endpoints.webhookEvents ??
          this.client.config.endpoints.sse ??
          this.client.config.endpoints.sendMessage,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            "Idempotency-Key": payload.requestId,
          },
          body: JSON.stringify(payload),
          signal: timeout.signal,
        },
      );
      if (!response.body) throw new Error("Readable stream unavailable");
      if (!response.headers.get("content-type")?.includes("text/event-stream"))
        throw new Error("Expected text/event-stream");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "",
        data: string[] = [];
      const dispatch = () => {
        if (data.length && !timeout.signal.aborted)
          this.client.config.parseEvents!(
            JSON.parse(data.join("\n")),
            payload,
          ).forEach((e) => this.events.emit(e));
        data = [];
      };
      const line = (value: string) => {
        if (value === "") dispatch();
        else if (value.startsWith("data:"))
          data.push(value.slice(5).replace(/^ /, ""));
      };
      try {
        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let match: RegExpExecArray | null;
          while ((match = /\r\n|\r(?!$)|\n/.exec(buffer))) {
            line(buffer.slice(0, match.index));
            buffer = buffer.slice(match.index + match[0].length);
          }
          if (done) {
            if (buffer) line(buffer.replace(/\r$/, ""));
            dispatch();
            break;
          }
        }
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
