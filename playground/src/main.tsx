import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { atom, useAtom } from "jotai";
import { languages, type LanguageCode } from "../../packages/chat-ui/src/i18n";
import { ChatWidget } from "../../packages/chat-ui/src/react";
import { ChatEngine } from "../../packages/chat-ui/src/core";
import type { ChatData } from "../../packages/chat-ui/src/types";
import { createMockEngine } from "./mock";
import "./playground.scss";
const modeAtom = atom("mock");
function App() {
  const [language, setLanguage] = useState<LanguageCode>("en"),
    [chatName, setChatName] = useState("Chat Studio"),
    [logoUrl, setLogoUrl] = useState(""),
    [primary, setPrimary] = useState("#5965dc");
  const [mode, setMode] = useAtom(modeAtom),
    [engine, setEngine] = useState(createMockEngine),
    [error, setError] = useState("");
  const branding = useMemo(
    () => ({ name: chatName, ...(logoUrl ? { logoUrl } : {}) }),
    [chatName, logoUrl],
  );
  const appearance = useMemo(
    () => ({ colors: { primary, primarySoft: `${primary}18` } }),
    [primary],
  );
  useEffect(() => {
    void engine.initialize();
    return () => engine.dispose();
  }, [engine]);
  return (
    <div className="playground">
      <form
        className="settings"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            if (mode === "mock") setEngine(createMockEngine());
            else {
              const data = JSON.parse(
                String(new FormData(event.currentTarget).get("data")),
              ) as ChatData;
              if (
                !Array.isArray(data.messages) ||
                !Array.isArray(data.conversations)
              )
                throw new Error("Provide messages and conversations arrays");
              setEngine(new ChatEngine({ data }));
            }
            setError("");
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <strong>
          Chat UI SDK <small>PLAYGROUND</small>
        </strong>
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
        <label>
          Data source
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="mock">In-memory callbacks</option>
            <option value="data">Host data preview</option>
          </select>
        </label>
        {mode === "data" && (
          <label>
            Host data
            <textarea
              name="data"
              aria-label="Host data"
              defaultValue={JSON.stringify(
                {
                  conversations: [
                    {
                      id: "example",
                      title: "Supplied history",
                      updatedAt: new Date().toISOString(),
                    },
                  ],
                  activeConversationId: "example",
                  messages: [],
                },
                null,
                2,
              )}
            />
          </label>
        )}
        <details className="branding-controls">
          <summary>Project appearance</summary>
          <label>
            Chat name
            <input
              aria-label="Chat name"
              value={chatName}
              onChange={(event) => setChatName(event.target.value)}
            />
          </label>
          <label>
            Logo URL
            <input
              aria-label="Logo URL"
              value={logoUrl}
              onChange={(event) => setLogoUrl(event.target.value)}
            />
          </label>
          <label>
            Primary color
            <input
              aria-label="Primary color"
              type="color"
              value={primary}
              onChange={(event) => setPrimary(event.target.value)}
            />
          </label>
        </details>
        <button type="submit">Apply configuration</button>
        <span className="error">{error}</span>
      </form>
      <div className="preview">
        <ChatWidget
          engine={engine}
          language={language}
          branding={branding}
          appearance={appearance}
        />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
