import { ChatEngine, CustomTransport } from "../core";
import type {
  ChatMessage,
  Conversation,
  HistoryProvider,
} from "../types";
/** Explicit demo backend: in-memory state, never enabled by production SDK defaults. */
export function createMockEngine(): ChatEngine {
  const conversations: Conversation[] = [];
  const messages = new Map<string, ChatMessage[]>();
  const history: HistoryProvider = {
    list: async () => ({ items: [...conversations] }),
    load: async (id) => ({ items: [...(messages.get(id) ?? [])] }),
    create: async (title) => {
      const item = {
        id: crypto.randomUUID(),
        title,
        updatedAt: new Date().toISOString(),
      };
      conversations.unshift(item);
      return item;
    },
    rename: async (id, title) => {
      const item = conversations.find((c) => c.id === id);
      if (item) item.title = title;
    },
    delete: async (id) => {
      const i = conversations.findIndex((c) => c.id === id);
      if (i >= 0) conversations.splice(i, 1);
      messages.delete(id);
    },
  };
  const transport = new CustomTransport(async (payload, signal, emit) => {
    const cid = payload.conversationId;
    const user: ChatMessage = {
      id: payload.userMessageId,
      conversationId: cid,
      role: "user",
      content: payload.content,
      attachments:
        engine.messages
          .list(cid)
          .find((message) => message.id === payload.userMessageId)
          ?.attachments ?? payload.attachments,
      status: "completed",
      createdAt: new Date().toISOString(),
    };
    const assistant: ChatMessage = {
      ...user,
      id: payload.assistantMessageId,
      role: "assistant",
      content: "",
      attachments: [],
      status: "streaming",
    };
    const list = (messages.get(cid) ?? []).filter(
      (m) => m.id !== user.id && m.id !== assistant.id,
    );
    messages.set(cid, [...list, user, assistant]);
    const content = `**Message received.** This is the mock transport, ready for your backend.\n\nYou said: ${payload.content}\n\n\`\`\`typescript\nconst chat = new ChatEngine(config);\nawait chat.initialize();\n\`\`\`\n\nTry attaching a file, switching conversations, or changing the theme.`;
    try {
      for (const token of content.match(/.{1,9}|\n/g) ?? []) {
        if (signal.aborted) {
          assistant.status = "cancelled";
          return;
        }
        await new Promise((r) => setTimeout(r, 20));
        assistant.content += token;
        emit({
          type: "message.delta",
          conversationId: cid,
          messageId: assistant.id,
          delta: token,
        });
      }
      assistant.status = "completed";
      emit({
        type: "message.completed",
        conversationId: cid,
        messageId: assistant.id,
      });
    } finally {
      if (signal.aborted) assistant.status = "cancelled";
    }
  });
  const engine: ChatEngine = new ChatEngine({
    transport,
    history,
    upload: async (file, signal, progress) => {
      for (const percent of [25, 60, 100]) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        await new Promise((r) => setTimeout(r, 40));
        progress(percent);
      }
      return { id: crypto.randomUUID(), url: undefined };
    },
    maxFileSize: 20 * 1024 * 1024,
  });
  return engine;
}
