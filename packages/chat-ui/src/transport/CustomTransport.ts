import type { ChatTransport, ChatEvent, SendMessagePayload } from "../types";
import { EventEmitter } from "../core/EventEmitter";
export class CustomTransport implements ChatTransport {
  private events = new EventEmitter<ChatEvent>();
  subscribe = this.events.subscribe;
  constructor(
    private send: (
      payload: SendMessagePayload,
      signal: AbortSignal,
      emit: (event: ChatEvent) => void,
    ) => Promise<void>,
    private lifecycle?: {
      connect?: () => Promise<void>;
      disconnect?: () => void;
      stop?: (id: string) => Promise<void>;
    },
  ) {}
  async connect(): Promise<void> {
    await this.lifecycle?.connect?.();
  }
  disconnect(): void {
    this.lifecycle?.disconnect?.();
  }
  stopMessage(id: string): Promise<void> {
    return this.lifecycle?.stop?.(id) ?? Promise.resolve();
  }
  sendMessage(payload: SendMessagePayload, signal: AbortSignal): Promise<void> {
    return this.send(payload, signal, (event) => {
      if (!signal.aborted) this.events.emit(event);
    });
  }
}
