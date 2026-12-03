"use client";
import { useEffect, useRef } from "react";
import type { WidgetOptions, WidgetHandle } from "@sdk/chat-ui";
export default function ChatClient(options: Omit<WidgetOptions, "engine">) {
  const host = useRef<HTMLDivElement>(null),
    handle = useRef<WidgetHandle>(),
    latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    let cancelled = false;
    void import("@sdk/chat-ui").then(({ mountChatWidget }) => {
      if (!cancelled && host.current)
        handle.current = mountChatWidget(host.current, latest.current);
    });
    return () => {
      cancelled = true;
      handle.current?.destroy();
    };
  }, []);
  useEffect(() => {
    void handle.current?.updateOptions(options);
  }, [options]);
  return <div ref={host} style={{ height: "90vh" }} />;
}
