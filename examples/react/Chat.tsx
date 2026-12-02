import { useEffect, useMemo } from "react";
import { ChatWidget } from "@your-scope/chat-ui/react";
import { makeEngine } from "../shared/config";
export function Chat() {
  const engine = useMemo(
    () => makeEngine("https://YOUR_BACKEND", async () => ""),
    [],
  );
  useEffect(() => {
    void engine.initialize();
    return () => engine.dispose();
  }, [engine]);
  return <ChatWidget engine={engine} style={{ height: "90vh" }} />;
}
