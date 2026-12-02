import { createElement, useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { WidgetOptions } from "../types";
import { mountChatWidget, type WidgetHandle } from "../components/ChatView";
export type { LanguageCode, TranslationOverrides } from "../i18n";
export interface ChatWidgetProps extends WidgetOptions {
  className?: string;
  style?: CSSProperties;
}
/** React prop changes are applied live. The host owns the engine lifecycle. */
export function ChatWidget({ className, style, ...options }: ChatWidgetProps) {
  const ref = useRef<HTMLDivElement>(null),
    widget = useRef<WidgetHandle | null>(null),
    latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    if (!ref.current) return;
    widget.current = mountChatWidget(ref.current, latest.current);
    return () => {
      widget.current?.destroy();
      widget.current = null;
    };
  }, [options.engine]);
  useEffect(() => {
    const ui = { ...latest.current };
    delete ui.backend;
    void widget.current?.updateOptions(ui).catch(() => {});
  }, [
    options.engine,
    options.language,
    options.translations,
    options.branding,
    options.appearance,
    options.shadow,
    options.theme,
    options.title,
    options.disabled,
    options.toolbar,
    options.onError,
    options.filePreview,
  ]);
  const appliedBackend = useRef(options.backend);
  useEffect(() => {
    if (appliedBackend.current === options.backend) return;
    appliedBackend.current = options.backend;
    if (options.backend)
      void widget.current
        ?.updateOptions({ backend: options.backend })
        .catch(() => {});
  }, [options.engine, options.backend]);
  return createElement("div", {
    ref,
    className,
    style: { height: "100%", ...style },
  });
}
