import { ChatEngine } from "../core";
/** Explicit in-memory demo callbacks, never enabled by a production widget. */
export function createMockEngine(): ChatEngine {
  const engine = new ChatEngine({
    optimistic: true,
    actions: {
      createConversation: (title) => ({
        id: crypto.randomUUID(),
        title,
        updatedAt: new Date().toISOString(),
      }),
      selectConversation: async () => {
        await new Promise((resolve) => setTimeout(resolve, 250));
      },
      renameConversation: () => {},
      deleteConversation: () => {},
      send: async (payload, { signal, emit }) => {
        const content = `**Message received.** This is an in-memory host callback demo.\n\nYou said: ${payload.content}\n\n\`\`\`typescript\nconst chat = new ChatEngine({ data, actions });\nawait chat.initialize();\n\`\`\`\n\nTry attaching a file, switching conversations, or changing the theme.`;
        for (const token of content.match(/.{1,9}|\n/g) ?? []) {
          if (signal.aborted) return;
          await new Promise((r) => setTimeout(r, 20));
          emit({
            type: "message.delta",
            conversationId: payload.conversationId,
            messageId: payload.assistantMessageId,
            delta: token,
          });
        }
        if (!signal.aborted)
          emit({
            type: "message.completed",
            conversationId: payload.conversationId,
            messageId: payload.assistantMessageId,
          });
      },
      upload: async (_file, signal, progress) => {
        for (const p of [25, 60, 100]) {
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          await new Promise((r) => setTimeout(r, 40));
          progress(p);
        }
        return { id: crypto.randomUUID() };
      },
    },
  });
  return engine;
}
