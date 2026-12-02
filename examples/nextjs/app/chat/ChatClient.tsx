"use client";
import { useEffect, useRef } from "react";
import { makeEngine } from "../../../shared/config";
export default function ChatClient() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void import("@your-scope/chat-ui").then(({ mountChatWidget }) => {
      if (cancelled || !host.current) return;
      const engine = makeEngine(window.location.origin, async () => "");
      const widget = mountChatWidget(host.current, { engine });
      void engine.initialize();
      cleanup = () => {
        widget.destroy();
        engine.dispose();
      };
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);
  return <div ref={host} style={{ height: "90vh" }} />;
}
