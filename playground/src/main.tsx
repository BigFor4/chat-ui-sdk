import { languages, type LanguageCode } from "../../packages/chat-ui/src/i18n";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { atom, useAtom } from "jotai";
import { ChatWidget } from "../../packages/chat-ui/src/react";
import {
  BackendClient,
  ChatEngine,
  HttpTransport,
  SseTransport,
  WebSocketTransport,
} from "../../packages/chat-ui/src/core";
import type {
  ChatEvent,
  Conversation,
  Page,
  ChatMessage,
} from "../../packages/chat-ui/src/types";
import { createMockEngine } from "./mock";
import "./playground.scss";
const modeAtom = atom("mock");
function App() {
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [mode, setMode] = useAtom(modeAtom),
    [engine, setEngine] = useState(createMockEngine),
    [error, setError] = useState("");
  useEffect(() => {
    void engine.initialize();
    return () => engine.dispose();
  }, [engine]);
  return (
    <div className="playground">
      <form
        className="settings"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const form = new FormData(e.currentTarget);
            if (mode === "mock") {
              setEngine(createMockEngine());
              return;
            }
            const value = (key: string) => String(form.get(key) || "");
            const parseEvents = (data: unknown): ChatEvent[] => {
              if (!Array.isArray(data))
                throw new Error(
                  "Demo backend expects an array of normalized ChatEvents",
                );
              return data as ChatEvent[];
            };
            const client = new BackendClient({
              api: {
                baseUrl: value("base"),
                tokenProvider: () => value("token"),
              },
              endpoints: {
                sendMessage: value("send"),
                upload: value("upload"),
                history: value("history"),
                conversations: value("conversations"),
                sse: value("sse"),
              },
              parseEvents,
              parseUpload: (data) => data as { id: string; url: string },
              parseHistory: (data) => data as Page<ChatMessage>,
              parseConversations: (data) => data as Page<Conversation>,
              parseConversation: (data) => data as Conversation,
            });
            const transport =
              mode === "ws"
                ? new WebSocketTransport({
                    url: value("ws"),
                    parse: parseEvents,
                  })
                : mode === "sse"
                  ? new SseTransport(client)
                  : new HttpTransport(client);
            setEngine(
              new ChatEngine({
                transport,
                history: client.history(),
                upload: client.upload,
              }),
            );
            setError("");
          } catch (err) {
            setError(String(err));
          }
        }}
      >
        <label>
          Language
          <select
            aria-label="Language"
            value={language}
            onChange={(event) =>
              setLanguage(event.target.value as LanguageCode)
            }
          >
            {languages.map((item) => (
              <option key={item.code} value={item.code}>
                {item.nativeName}
              </option>
            ))}
          </select>
        </label>
        <strong>
          Chat UI SDK <small>PLAYGROUND</small>
        </strong>
        <label>
          Transport
          <select
            aria-label="Transport"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="mock">Mock backend</option>
            <option value="http">HTTP</option>
            <option value="sse">SSE</option>
            <option value="ws">WebSocket</option>
          </select>
        </label>
        {mode !== "mock" && (
          <details open>
            <summary>Backend configuration</summary>
            {[
              ["base", "API base URL", ""],
              ["token", "Browser token", ""],
              ["send", "Chat endpoint", "/chat/send"],
              ["upload", "Upload endpoint", "/files/upload"],
              ["history", "History endpoint", "/chat/history"],
              [
                "conversations",
                "Conversations endpoint",
                "/chat/conversations",
              ],
              ["sse", "SSE endpoint", "/chat/stream"],
              ["ws", "WebSocket URL", ""],
            ].map(([name, label, value]) => (
              <label key={name}>
                {label}
                <input
                  name={name}
                  type={name === "token" ? "password" : "text"}
                  defaultValue={value}
                />
              </label>
            ))}
            <p>
              Browser tokens are inspectable. Use a backend proxy for long-lived
              secrets. WebSocket authentication uses a secure cookie or a custom
              authenticate callback.
            </p>
          </details>
        )}
        <button type="submit">Apply configuration</button>
        <span className="error">{error}</span>
      </form>
      <div className="preview">
        <ChatWidget engine={engine} language={language} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
