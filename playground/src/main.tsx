import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { atom, useAtom } from "jotai";
import { languages, type LanguageCode } from "../../packages/chat-ui/src/i18n";
import { ChatWidget } from "../../packages/chat-ui/src/react";
import type { ChatColors } from "../../packages/chat-ui/src/types";
import { createMockEngine } from "./mock";
import "./playground.scss";
const languageAtom = atom<LanguageCode>("en");
const initialColors: ChatColors = {
  primary: "#5965dc",
  primarySoft: "#eef0ff",
  background: "#ffffff",
  surface: "#f6f7f9",
  text: "#242735",
  muted: "#7a7e8b",
  border: "#e8e9ef",
  error: "#be3144",
  buttonText: "#ffffff",
};
const colorLabels: Record<keyof ChatColors, string> = {
  primary: "Primary color",
  primarySoft: "Selection color",
  background: "Chat background",
  surface: "Sidebar / cards",
  text: "Text color",
  muted: "Secondary text",
  border: "Border color",
  error: "Error color",
  buttonText: "Button text",
};
function ColorCode({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      aria-label={`${label} code`}
      value={draft}
      maxLength={7}
      pattern="#[0-9a-fA-F]{6}"
      onChange={(e) => {
        setDraft(e.target.value);
        if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value);
      }}
      onBlur={() => setDraft(value)}
    />
  );
}
function App() {
  const [language, setLanguage] = useAtom(languageAtom),
    [chatName, setChatName] = useState("Chat Studio"),
    [logoUrl, setLogoUrl] = useState(""),
    [colors, setColors] = useState(initialColors);
  const [engine] = useState(createMockEngine);
  const branding = useMemo(
    () => ({ name: chatName, logoUrl }),
    [chatName, logoUrl],
  );
  const appearance = useMemo(() => ({ colors }), [colors]);
  useEffect(() => {
    void engine.initialize();
    return () => engine.dispose();
  }, [engine]);
  useEffect(
    () => () => {
      if (logoUrl.startsWith("blob:")) URL.revokeObjectURL(logoUrl);
    },
    [logoUrl],
  );
  return (
    <div className="playground">
      <div className="settings">
        <div className="settings-top">
          <strong>
            Chat UI SDK <small>PLAYGROUND</small>
          </strong>
          <label>
            Language
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            >
              {languages.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.nativeName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <details className="branding-controls">
          <summary>Project appearance</summary>
          <div className="appearance-grid">
            <label>
              Chat name
              <input
                aria-label="Chat name"
                value={chatName}
                onChange={(e) => setChatName(e.target.value)}
              />
            </label>
            <label>
              Upload logo
              <input
                aria-label="Upload logo"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (
                    file &&
                    [
                      "image/png",
                      "image/jpeg",
                      "image/webp",
                      "image/gif",
                    ].includes(file.type)
                  )
                    setLogoUrl(URL.createObjectURL(file));
                }}
              />
            </label>
            <div className="logo-sample">
              {logoUrl && (
                <>
                  <img src={logoUrl} alt="Uploaded logo" />
                  <button onClick={() => setLogoUrl("")}>Remove logo</button>
                </>
              )}
            </div>
            {(Object.keys(initialColors) as (keyof ChatColors)[]).map((key) => (
              <label key={key}>
                {colorLabels[key]}
                <span className="color-field">
                  <input
                    aria-label={colorLabels[key]}
                    type="color"
                    value={colors[key]}
                    onChange={(e) =>
                      setColors((old) => ({ ...old, [key]: e.target.value }))
                    }
                  />
                  <ColorCode
                    label={colorLabels[key]}
                    value={colors[key]}
                    onChange={(value) =>
                      setColors((old) => ({ ...old, [key]: value }))
                    }
                  />
                </span>
              </label>
            ))}
          </div>
          <p>
            Changes apply immediately. These controls belong to the playground
            only.
          </p>
        </details>
      </div>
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
