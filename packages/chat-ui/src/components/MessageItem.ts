import { translateError } from "../i18n";
import type { Translate, LanguageCode } from "../i18n";
import { marked } from "marked";
import DOMPurify from "dompurify";
import type { ChatMessage, Attachment, BrandingConfig } from "../types";
import { ClipboardManager } from "../core/ClipboardManager";
import { button, element, safeUrl } from "./dom";
export function messageItem(
  message: ChatMessage,
  retry: () => void,
  report: (e: unknown) => void,
  preview: (attachment: Attachment) => void,
  t: Translate,
  language: LanguageCode,
  branding?: BrandingConfig,
  canRetry = true,
): HTMLElement {
  const row = element("article", `chat-message chat-message--${message.role}`);
  row.dataset.messageId = message.id;
  const meta = element(
    "div",
    "chat-message-meta",
    message.role === "assistant"
      ? `✳ ${branding?.assistantName ?? t("assistant")}`
      : message.role === "user"
        ? (branding?.userName ?? t("you"))
        : t("system"),
  );
  const time = element(
    "time",
    "",
    new Date(message.createdAt).toLocaleTimeString(language, {
      hour: "2-digit",
      minute: "2-digit",
    }),
  );
  time.dateTime = message.createdAt;
  if (message.role === "assistant" && branding?.assistantAvatarUrl) {
    const avatar = element("img", "chat-assistant-avatar");
    avatar.src = safeUrl(branding.assistantAvatarUrl)!;
    avatar.alt = branding.assistantName ?? t("assistant");
    avatar.referrerPolicy = "no-referrer";
    meta.prepend(avatar);
  }
  meta.append(time);
  row.append(meta);
  const content = element("div", "chat-markdown");
  content.innerHTML = DOMPurify.sanitize(
    marked.parse(message.content, { async: false, gfm: true, breaks: true }),
    {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["img", "style", "input", "form", "video", "audio"],
      FORBID_ATTR: ["style"],
    },
  );
  content.querySelectorAll("a").forEach((a) => {
    const href = safeUrl(a.getAttribute("href") ?? undefined);
    if (!href) a.removeAttribute("href");
    else {
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  });
  content.querySelectorAll("pre").forEach((pre) => {
    const code = pre.querySelector("code");
    const copy = button(t("copyCode"), () => {
      void ClipboardManager.copy(code?.textContent ?? "").catch(report);
    });
    pre.prepend(copy);
  });
  row.append(content);
  for (const attachment of message.attachments) {
    const url = safeUrl(attachment.previewUrl, true) ?? safeUrl(attachment.url);
    if (url && /^image\/(png|jpeg|gif|webp|avif)$/.test(attachment.type)) {
      const img = element("img", "chat-message-image");
      img.src = url;
      img.alt = attachment.name;
      const open = button(t("preview", { name: attachment.name }), () =>
        preview(attachment),
      );
      open.classList.add("chat-image-open");
      open.replaceChildren(img);
      row.append(open);
    }
    const file = button(
      t("preview", { name: attachment.name }),
      () => preview(attachment),
      attachment.name,
    );
    file.classList.add("chat-file");
    row.append(file);
  }
  if (message.status === "pending" || message.status === "streaming") {
    const loading = element("span", "chat-loading", "● ● ●");
    loading.setAttribute("role", "status");
    loading.setAttribute("aria-label", t("generating"));
    row.append(loading);
  }
  if (message.error)
    row.append(element("p", "chat-error", translateError(message.error, t)));
  const actions = element("div", "chat-message-actions");
  actions.append(
    button(
      t("copyMessage"),
      () => {
        void ClipboardManager.copy(message.content).catch(report);
      },
      "⧉",
    ),
    element("span", "", t(message.status)),
  );
  if (
    canRetry &&
    message.role === "assistant" &&
    !["pending", "streaming"].includes(message.status)
  )
    actions.append(button(t("retryMessage"), retry, "↻"));
  row.append(actions);
  return row;
}
