import {
  BackendClient,
  ChatEngine,
  HttpTransport,
} from "@your-scope/chat-ui/core";
import type {
  ChatEvent,
  ChatMessage,
  Conversation,
  Page,
} from "@your-scope/chat-ui/core";
/** Replace parsers with your backend's validated schema mappings. Token comes from the host. */
export function makeEngine(
  baseUrl: string,
  tokenProvider: () => Promise<string>,
): ChatEngine {
  const client = new BackendClient({
    api: { baseUrl, tokenProvider },
    endpoints: {
      sendMessage: "/chat/send",
      upload: "/files/upload",
      history: "/chat/history",
      conversations: "/chat/conversations",
    },
    parseEvents: (data) => data as ChatEvent[],
    parseUpload: (data) => data as { id: string; url: string },
    parseHistory: (data) => data as Page<ChatMessage>,
    parseConversations: (data) => data as Page<Conversation>,
    parseConversation: (data) => data as Conversation,
  });
  return new ChatEngine({
    transport: new HttpTransport(client),
    history: client.history(),
    upload: client.upload,
  });
}
