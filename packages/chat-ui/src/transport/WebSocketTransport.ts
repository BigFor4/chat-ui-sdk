import type { ChatTransport, ChatEvent, SendMessagePayload } from "../types";
import { EventEmitter } from "../core/EventEmitter";
export interface WebSocketOptions {
  url: string;
  parse: (data: unknown) => ChatEvent[];
  serialize?: (payload: SendMessagePayload) => unknown;
  protocols?: string[];
  timeout?: number;
  reconnect?: { attempts: number; delayMs: number };
  authenticate?: (socket: WebSocket) => Promise<void>;
}
export class WebSocketTransport implements ChatTransport {
  private socket?: WebSocket;
  private events = new EventEmitter<ChatEvent>();
  subscribe = this.events.subscribe;
  private closed = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending = new Map<
    string,
    { resolve: () => void; reject: (e: Error) => void; clean: () => void }
  >();
  private connecting?: Promise<void>;
  constructor(readonly options: WebSocketOptions) {
    const url = new URL(options.url);
    if (!["ws:", "wss:"].includes(url.protocol) || url.username || url.password)
      throw new Error("Invalid WebSocket URL");
  }
  connect(): Promise<void> {
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.closed = false;
    this.events.emit({ type: "connection.status", status: "connecting" });
    this.connecting = new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(this.options.url, this.options.protocols);
      this.socket = socket;
      const timeout = setTimeout(() => {
        reject(new Error("WebSocket connection timeout"));
        socket.close();
      }, this.options.timeout ?? 30000);
      socket.onopen = () => {
        void (async () => {
          try {
            await this.options.authenticate?.(socket);
            clearTimeout(timeout);
            this.attempt = 0;
            this.events.emit({
              type: "connection.status",
              status: "connected",
            });
            resolve();
          } catch (e) {
            reject(e);
            socket.close();
          }
        })();
      };
      socket.onmessage = (e) => {
        try {
          for (const event of this.options.parse(JSON.parse(String(e.data)))) {
            this.events.emit(event);
            if (
              "messageId" in event &&
              [
                "message.completed",
                "message.failed",
                "message.cancelled",
              ].includes(event.type)
            ) {
              const pending = this.pending.get(event.messageId);
              if (event.type === "message.failed")
                pending?.reject(new Error(event.error));
              else pending?.resolve();
              pending?.clean();
              this.pending.delete(event.messageId);
            }
          }
        } catch {
          this.fail(new Error("Invalid WebSocket event"));
          socket.close();
        }
      };
      socket.onerror = () => reject(new Error("WebSocket connection failed"));
      socket.onclose = () => {
        clearTimeout(timeout);
        reject(new Error("WebSocket disconnected"));
        this.events.emit({ type: "connection.status", status: "disconnected" });
        this.fail(new Error("WebSocket disconnected during generation"));
        if (
          !this.closed &&
          this.attempt++ < (this.options.reconnect?.attempts ?? 3)
        )
          this.timer = setTimeout(() => {
            void this.connect().catch(() => {});
          }, this.options.reconnect?.delayMs ?? 1000);
      };
    }).finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }
  private fail(error: Error): void {
    for (const item of this.pending.values()) {
      item.reject(error);
      item.clean();
    }
    this.pending.clear();
  }
  disconnect(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.fail(new Error("Disconnected"));
    this.socket?.close();
  }
  async sendMessage(
    payload: SendMessagePayload,
    signal: AbortSignal,
  ): Promise<void> {
    await this.connect();
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    return new Promise<void>((resolve, reject) => {
      const abort = () => {
        this.pending.delete(payload.assistantMessageId);
        clean();
        reject(new DOMException("Aborted", "AbortError"));
      };
      const timer = setTimeout(() => {
        this.pending.delete(payload.assistantMessageId);
        clean();
        reject(new Error("WebSocket generation timeout"));
      }, this.options.timeout ?? 120000);
      const clean = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      };
      signal.addEventListener("abort", abort, { once: true });
      this.pending.set(payload.assistantMessageId, { resolve, reject, clean });
      try {
        this.socket!.send(
          JSON.stringify(
            this.options.serialize?.(payload) ?? {
              type: "message.send",
              ...payload,
            },
          ),
        );
      } catch (e) {
        clean();
        this.pending.delete(payload.assistantMessageId);
        reject(e);
      }
    });
  }
  async stopMessage(conversationId: string): Promise<void> {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(
        JSON.stringify({ type: "message.stop", conversationId }),
      );
  }
}
