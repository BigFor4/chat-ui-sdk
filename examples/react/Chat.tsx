import { useEffect, useState } from "react";
import { ChatWidget } from "@your-scope/chat-ui/react";
import { ChatEngine } from "@your-scope/chat-ui/core";
import type { WidgetOptions } from "@your-scope/chat-ui/core";
import { makeEngine } from "../shared/config";
export function Chat(
  props: Pick<
    WidgetOptions,
    "language" | "backend" | "branding" | "appearance" | "translations"
  >,
) {
  const [engine, setEngine] = useState<ChatEngine>();
  useEffect(() => {
    const current = makeEngine(window.location.origin, async () => "");
    setEngine(current);
    void current.initialize();
    return () => current.dispose();
  }, []);
  return engine ? (
    <ChatWidget engine={engine} {...props} style={{ height: "90vh" }} />
  ) : null;
}
