import type { ChatEvent, ChatMessage } from "../types";
export class MessageManager {
  private data = new Map<string, ChatMessage[]>();
  list(conversationId: string): ChatMessage[] {
    return this.data.get(conversationId) ?? [];
  }
  set(conversationId: string, messages: ChatMessage[]): void {
    this.data.set(conversationId, [
      ...new Map(messages.map((m) => [m.id, m])).values(),
    ]);
  }
  add(message: ChatMessage): void {
    this.set(message.conversationId, [
      ...this.list(message.conversationId).filter((m) => m.id !== message.id),
      message,
    ]);
  }
  update(
    conversationId: string,
    id: string,
    changes: Partial<ChatMessage>,
  ): void {
    this.set(
      conversationId,
      this.list(conversationId).map((m) =>
        m.id === id ? { ...m, ...changes, id, conversationId } : m,
      ),
    );
  }
  removeConversation(id: string): void {
    this.data.delete(id);
  }
  apply(event: ChatEvent): void {
    if (event.type === "message.created") {
      this.add(event.message);
      return;
    }
    if (!("messageId" in event)) return;
    const message = this.list(event.conversationId).find(
      (m) => m.id === event.messageId,
    );
    if (
      !message ||
      ["completed", "failed", "cancelled"].includes(message.status)
    )
      return;
    if (event.type === "message.delta")
      this.update(event.conversationId, event.messageId, {
        content: message.content + event.delta,
        status: "streaming",
      });
    else
      this.update(event.conversationId, event.messageId, {
        status:
          event.type === "message.completed"
            ? "completed"
            : event.type === "message.cancelled"
              ? "cancelled"
              : "failed",
        ...("error" in event ? { error: event.error } : {}),
      });
  }
}
