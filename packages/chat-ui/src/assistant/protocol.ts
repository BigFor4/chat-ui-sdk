export interface ToolRequest {
  id: string;
  name: string;
  input: Record<string, unknown>;
}
/** Every server event carries the run sequence number used to resume after a dropped connection. */
export type AssistantStreamEvent = { seq?: number } & (
  | {
      type: "message_start";
      runId: string;
      messageId: string;
      conversationId: string;
    }
  | { type: "text_delta"; text: string }
  | { type: "tool_request"; runId: string; tool: ToolRequest }
  | { type: "message_end"; status: "completed" | "interrupted" }
  /** A read starts (phase "start") and ends (phase "end", with ok); id pairs the two. */
  | {
      type: "activity";
      name: string;
      id?: string;
      phase?: "start" | "end";
      ok?: boolean;
    }
  /** A short note the model writes between reads. */
  | { type: "progress"; text: string }
  /** Server-side preparation, such as summarising earlier messages. */
  | { type: "status"; text: string }
  | { type: "conversation_title"; conversationId: string; title: string }
  | { type: "usage"; usage: NonNullable<import("../types").ChatData["usage"]> }
  | { type: "error"; message: string }
);

/** SSE framing is independent of fetch chunk boundaries, UTF-8 and CR/LF splits. */
export class SSEParser {
  private buffer = "";
  private data: string[] = [];
  private event = "message";
  private skipLF = false;
  constructor(private emit: (event: { event: string; data: string }) => void) {}
  feed(chunk: string) {
    for (const character of chunk) {
      if (this.skipLF) {
        this.skipLF = false;
        if (character === "\n") continue;
      }
      if (character === "\r" || character === "\n") {
        this.line(this.buffer);
        this.buffer = "";
        this.skipLF = character === "\r";
      } else {
        this.buffer += character;
        if (this.buffer.length > 1024 * 1024)
          throw new Error("SSE line exceeds limit");
      }
    }
  }
  private line(line: string) {
    if (!line) {
      if (this.data.length)
        this.emit({ event: this.event, data: this.data.join("\n") });
      this.data = [];
      this.event = "message";
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":"),
      key = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (key === "data") {
      this.data.push(value);
      if (this.data.join("").length > 1024 * 1024)
        throw new Error("SSE event exceeds limit");
    }
    if (key === "event") this.event = value;
  }
  finish() {
    // Per SSE specification, an incomplete event at EOF is not dispatched.
    this.buffer = "";
    this.data = [];
  }
}
