import { ChatWidget, type ChatWidgetProps } from "@sdk/chat-ui/react";
/** Host owns messages/history and callbacks; no service settings enter the widget. */
export function Chat(props: Omit<ChatWidgetProps, "engine">) {
  return <ChatWidget {...props} style={{ height: "90vh", ...props.style }} />;
}
