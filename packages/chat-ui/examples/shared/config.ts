import type { ChatData } from "@sdk/chat-ui/core";
/** Demo view data; replace with your application's current state. */
export function createChatData(): ChatData {
  return {
    conversations: [
      {
        id: "example",
        title: "My conversation",
        updatedAt: new Date().toISOString(),
      },
    ],
    activeConversationId: "example",
    messages: [],
  };
}
