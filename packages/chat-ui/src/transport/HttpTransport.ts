import type { ChatTransport, ChatEvent, SendMessagePayload } from "../types";
import { EventEmitter } from "../core/EventEmitter";
import { BackendClient } from "./BackendClient";
export class HttpTransport implements ChatTransport {
  protected events = new EventEmitter<ChatEvent>();
  subscribe = this.events.subscribe;
  constructor(readonly client: BackendClient) {
    if (!client.config.parseEvents) throw new Error("parseEvents is required");
  }
  async connect(): Promise<void> {
    this.events.emit({ type: "connection.status", status: "connected" });
  }
  disconnect(): void {
    this.events.emit({ type: "connection.status", status: "disconnected" });
  }
  async sendMessage(
    payload: SendMessagePayload,
    signal: AbortSignal,
  ): Promise<void> {
    const response = await this.client.request(
      this.client.config.endpoints.sendMessage,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": payload.requestId,
        },
        body: JSON.stringify(payload),
        signal,
      },
      true,
    );
    const data: unknown = await response.json();
    if (!signal.aborted)
      this.client.config.parseEvents!(data, payload).forEach((e) =>
        this.events.emit(e),
      );
  }
}
