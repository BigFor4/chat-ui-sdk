import { registerChatWidget } from "@sdk/chat-ui";
import { createChatData } from "../shared/config";
registerChatWidget();
const widget = document.createElement("chat-widget");
widget.style.cssText = "display:block;height:100%";
const data = createChatData();
widget.options = {
  data,
  actions: {
    send: (payload) => {
      // The host's service/state layer receives the intent. Supply replies via widget.data.
      const message = {
        id: payload.userMessageId,
        conversationId: payload.conversationId,
        role: "user",
        content: payload.content,
        status: "completed",
        createdAt: new Date().toISOString(),
        attachments: payload.attachments,
      };
      data.messages = [...data.messages, message];
      widget.data = { ...data };
    },
  },
};
document.querySelector("#chat").append(widget);
// Later: widget.data = {conversations:nextHistory, messages:nextMessages, activeConversationId};
