import { ChatEngine } from "../core/ChatEngine";
import { assertDataOnly } from "../core/dataOnly";
import { translateError } from "../i18n";
import {
  validateAppearance,
  validateBranding,
  applyAppearance,
  brandMark,
} from "./branding";
import { createTranslator, languageDirection, isLanguageCode } from "../i18n";
import type { Attachment } from "../types";
import type { WidgetOptions } from "../types";
import { errorText } from "../core/EventEmitter";
import { ClipboardManager } from "../core/ClipboardManager";
import { element, button, safeUrl } from "./dom";
import { AttachmentViewer } from "./preview/AttachmentViewer";
import { messageItem } from "./MessageItem";
import css from "../styles/chat.scss?inline";
interface ViewState {
  focus: boolean;
  start: number;
  end: number;
  scroll: number;
  sidebar: boolean;
  attachment?: Attachment;
  theme: "light" | "dark";
}
interface ViewHandle {
  element: HTMLElement;
  destroy(): void;
  setTheme(theme: "light" | "dark"): void;
  getState(): ViewState;
  restoreState(state: ViewState): void;
}
type ResolvedOptions = WidgetOptions & { engine: ChatEngine };
export interface WidgetHandle {
  readonly engine: ChatEngine;
  element: HTMLElement;
  updateOptions(options: Partial<WidgetOptions>): Promise<void>;
  destroy(): void;
  setTheme(theme: "light" | "dark"): void;
}
function createChatView(
  host: HTMLElement,
  options: ResolvedOptions,
): ViewHandle {
  const { engine } = options;
  const language = options.language ?? "en",
    t = createTranslator(language, options.translations);
  const root =
    options.shadow === false
      ? host
      : (host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  const style = element("style");
  style.textContent = css;
  const shell = element("div", "chat-sdk");
  shell.dataset.theme = options.theme ?? "light";
  shell.lang = language;
  shell.dir = languageDirection(language);
  root.append(style, shell);
  const viewer = new AttachmentViewer(shell, options.filePreview, t);
  const sidebar = element("aside", "chat-sidebar"),
    brand = element("div", "chat-brand"),
    history = element("nav", "chat-history");
  brand.append(
    brandMark(options.branding),
    element("span", "", options.branding?.name ?? "Chat Studio"),
  );
  applyAppearance(shell, options.appearance);
  history.setAttribute("aria-label", t("conversations"));
  const report = (e: unknown) => {
    engine.error = errorText(e);
    options.onError?.(e instanceof Error ? e : new Error(errorText(e)));
    engine.notify();
  };
  const displayTitle = (title: string) =>
    title === "New conversation" ? t("newConversation") : title;
  const run = (action: () => Promise<void>) => {
    void action().catch(report);
  };
  sidebar.append(
    brand,
    button(
      t("newConversation"),
      () => {
        shell.classList.remove("chat-history-open");
        run(() => engine.create());
      },
      `＋  ${t("newConversation")}`,
    ),
    element("div", "chat-section-label", t("conversations")),
    history,
    element(
      "div",
      "chat-sidebar-footer",
      options.branding?.sidebarText ?? t("sidebarFooter"),
    ),
  );
  const main = element("main", "chat-main"),
    header = element("header", "chat-header");
  const heading = element("strong", "", options.title ?? t("workspace"));
  const connection = element("span", "chat-header-status");
  header.append(
    button(
      t("toggleHistory"),
      () => shell.classList.toggle("chat-history-open"),
      "☰",
    ),
    heading,
    connection,
    button(
      t("toggleTheme"),
      () => {
        shell.dataset.theme = shell.dataset.theme === "dark" ? "light" : "dark";
        applyAppearance(shell, options.appearance);
      },
      "◐",
    ),
  );
  const list = element("div", "chat-messages");
  list.setAttribute("role", "log");
  list.setAttribute("aria-label", t("messages"));
  const status = element("div", "chat-notice");
  status.setAttribute("role", "status");
  const composer = element("form", "chat-composer"),
    previews = element("div", "chat-previews"),
    textarea = element("textarea", "chat-input");
  textarea.placeholder = t("placeholder");
  textarea.setAttribute("aria-label", t("message"));
  textarea.rows = 1;
  textarea.disabled = !!options.disabled;
  const toolbar = element("div", "chat-toolbar"),
    file = element("input");
  file.type = "file";
  file.multiple = true;
  file.hidden = true;
  file.accept = engine.config.allowedMimeTypes?.join(",") ?? "";
  const resize = () => {
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  };
  textarea.oninput = () => {
    engine.draft.text = textarea.value;
    resize();
    send.disabled =
      !!options.disabled ||
      !engine.config.actions?.send ||
      (!engine.busy &&
        !textarea.value.trim() &&
        !engine.draft.attachments.length);
  };
  textarea.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!send.disabled) {
        if (engine.busy) engine.stop();
        else run(() => engine.send());
      }
    }
  };
  textarea.onpaste = (e) => {
    if (!e.clipboardData) return;
    const files = ClipboardManager.files(e.clipboardData);
    if (files.length) {
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      if (text) {
        textarea.setRangeText(
          text,
          textarea.selectionStart,
          textarea.selectionEnd,
          "end",
        );
        engine.draft.text = textarea.value;
      }
      run(() => engine.addFiles(files));
    }
  };
  file.onchange = () => {
    run(() => engine.addFiles(Array.from(file.files ?? [])));
    file.value = "";
  };
  const upload = button(t("attachFiles"), () => file.click(), "＋");
  upload.disabled = !!options.disabled;
  const custom = element("div", "chat-custom-toolbar");
  options.toolbar?.(custom, engine);
  const send = button(
    t("sendMessage"),
    () => {
      if (engine.busy) engine.stop();
      else run(() => engine.send());
    },
    "↑",
  );
  send.classList.add("chat-send");
  toolbar.append(
    upload,
    element("span", "chat-toolbar-hint", t("toolbarHint")),
    custom,
    send,
  );
  composer.append(previews, textarea, toolbar, file);
  composer.onsubmit = (e) => e.preventDefault();
  let dragDepth = 0;
  composer.ondragenter = (e) => {
    e.preventDefault();
    dragDepth++;
    composer.classList.add("chat-dragging");
  };
  composer.ondragover = (e) => e.preventDefault();
  composer.ondragleave = () => {
    if (--dragDepth <= 0) composer.classList.remove("chat-dragging");
  };
  composer.ondrop = (e) => {
    e.preventDefault();
    dragDepth = 0;
    composer.classList.remove("chat-dragging");
    if (e.dataTransfer && !options.disabled)
      run(() => engine.addFiles(Array.from(e.dataTransfer!.files)));
  };
  const footer = element(
    "div",
    "chat-footer",
    options.branding?.footerText ?? t("footer"),
  );
  footer.hidden = options.branding?.showFooter === false;
  main.append(header, list, status, composer, footer);
  shell.append(sidebar, main);
  let renderedMessages = "",
    renderedHistory = "",
    renderedAttachments = "";
  function render(): void {
    connection.textContent = engine.busy ? `● ${t("generating")}` : "";
    const createButton =
      sidebar.querySelector<HTMLButtonElement>(".chat-button");
    if (createButton)
      createButton.disabled = !engine.config.actions?.createConversation;
    const conversations = JSON.stringify([
      engine.history.items,
      engine.activeId,
      engine.history.cursor,
      engine.history.loading,
    ]);
    if (conversations !== renderedHistory) {
      renderedHistory = conversations;
      history.replaceChildren();
      for (const conversation of engine.history.items) {
        const row = element(
          "div",
          `chat-history-row ${conversation.id === engine.activeId ? "is-active" : ""}`,
        );
        row.append(
          button(displayTitle(conversation.title), () => {
            shell.classList.remove("chat-history-open");
            run(() => engine.select(conversation.id));
          }),
        );
        row.append(
          button(
            t("rename", { name: displayTitle(conversation.title) }),
            () => {
              const title = prompt(
                t("conversationTitle"),
                displayTitle(conversation.title),
              );
              if (title)
                run(async () => {
                  await engine.history.rename(conversation.id, title);
                  engine.notify();
                });
            },
            "✎",
          ),
          button(
            t("delete", { name: displayTitle(conversation.title) }),
            () => run(() => engine.delete(conversation.id)),
            "×",
          ),
        );
        const actions = row.querySelectorAll("button");
        actions[1].disabled = !engine.config.actions?.renameConversation;
        actions[2].disabled = !engine.config.actions?.deleteConversation;
        history.append(row);
      }
      if (engine.history.cursor)
        history.append(
          button(t("loadMore"), () =>
            run(async () => {
              await engine.history.list(true);
              engine.notify();
            }),
          ),
        );
    }
    const conversationTitle = engine.history.items.find(
      (c) => c.id === engine.activeId,
    )?.title;
    heading.textContent =
      conversationTitle && conversationTitle !== "New conversation"
        ? conversationTitle
        : (options.title ??
          options.branding?.name ??
          displayTitle(conversationTitle ?? t("workspace")));
    const messages = engine.messages.list(engine.activeId);
    const signature = JSON.stringify([
      engine.activeId,
      messages,
      engine.loading,
      engine.messageCursor,
    ]);
    if (signature !== renderedMessages) {
      renderedMessages = signature;
      const nearBottom =
        list.scrollHeight - list.scrollTop - list.clientHeight < 90;
      list.replaceChildren();
      if (engine.messageCursor)
        list.append(
          button(t("loadEarlier"), () => run(() => engine.moreMessages())),
        );
      if (!messages.length) {
        const empty = element("div", "chat-empty");
        empty.append(
          brandMark(options.branding, "chat-empty-mark"),
          element("h1", "", options.branding?.welcomeTitle ?? t("emptyTitle")),
          element(
            "p",
            "",
            options.branding?.welcomeDescription ?? t("emptyDescription"),
          ),
          element("span", "chat-empty-tag", t("emptyTag")),
        );
        list.append(empty);
      }
      messages.forEach((m) =>
        list.append(
          messageItem(
            m,
            () => run(() => engine.retry(m.id)),
            report,
            (attachment) => viewer.open(attachment),
            t,
            language,
            options.branding,
            !!(engine.config.actions?.retry ?? engine.config.actions?.send),
          ),
        ),
      );
      if (nearBottom) list.scrollTop = list.scrollHeight;
    }
    if (textarea.value !== engine.draft.text) {
      textarea.value = engine.draft.text;
      resize();
    }
    const attachments = JSON.stringify(
      engine.draft.attachments.map(({ id, name, status, progress, error }) => ({
        id,
        name,
        status,
        progress,
        error,
      })),
    );
    if (attachments !== renderedAttachments) {
      renderedAttachments = attachments;
      previews.replaceChildren();
      for (const attachment of engine.draft.attachments) {
        const preview = element("div", "chat-attachment");
        const open = button(t("preview", { name: attachment.name }), () =>
          viewer.open(attachment),
        );
        open.classList.add("chat-attachment-open");
        open.textContent = "";
        const url = safeUrl(attachment.previewUrl, true);
        if (url) {
          const img = element("img");
          img.src = url;
          img.alt = attachment.name;
          open.prepend(img);
        }
        open.append(
          element(
            "span",
            "",
            `${attachment.name} · ${attachment.status === "pending" ? t("readyUpload") : attachment.status === "failed" ? attachment.error : `${Math.round(attachment.progress)}%`}`,
          ),
        );
        preview.append(open);
        if (attachment.status === "failed")
          preview.append(
            button(
              t("retryUpload", { name: attachment.name }),
              () => run(() => engine.uploadAttachment(attachment.id)),
              "↻",
            ),
          );
        preview.append(
          button(
            t("remove", { name: attachment.name }),
            () => engine.removeAttachment(attachment.id),
            "×",
          ),
        );
        previews.append(preview);
      }
    }
    status.textContent = translateError(
      engine.error ??
        engine.history.error ??
        (engine.loading ? t("loadingHistory") : ""),
      t,
    );
    status.classList.toggle(
      "chat-error",
      !!engine.error || !!engine.history.error,
    );
    send.textContent = engine.busy ? "■" : "↑";
    send.setAttribute(
      "aria-label",
      engine.busy ? t("stopGeneration") : t("sendMessage"),
    );
    send.title = engine.busy ? t("stopGeneration") : t("sendMessage");
    send.disabled =
      !!options.disabled ||
      !engine.config.actions?.send ||
      (!engine.busy &&
        (!engine.activeId ||
          (!engine.draft.text.trim() && !engine.draft.attachments.length)));
    textarea.disabled =
      !!options.disabled || !engine.activeId || !engine.config.actions?.send;
    upload.disabled = textarea.disabled;
  }
  const unsubscribe = engine.changes.subscribe(render);
  render();
  return {
    element: shell,
    destroy() {
      viewer.close();
      unsubscribe();
      style.remove();
      shell.remove();
    },
    getState() {
      return {
        focus:
          (root instanceof ShadowRoot
            ? root.activeElement
            : document.activeElement) === textarea,
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
        scroll: list.scrollTop,
        sidebar: shell.classList.contains("chat-history-open"),
        attachment: viewer.currentAttachment,
        theme: shell.dataset.theme as "light" | "dark",
      };
    },
    restoreState(state) {
      list.scrollTop = state.scroll;
      shell.classList.toggle("chat-history-open", state.sidebar);
      shell.dataset.theme = state.theme;
      applyAppearance(shell, options.appearance);
      if (state.focus) {
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(state.start, state.end);
      }
      if (state.attachment) viewer.open(state.attachment);
    },
    setTheme(theme) {
      shell.dataset.theme = theme;
      applyAppearance(shell, options.appearance);
    },
  };
}

/** Update properties through this handle; chat state stays in the same engine. */
export function mountChatWidget(
  host: HTMLElement,
  initialOptions: WidgetOptions,
): WidgetHandle {
  assertDataOnly(initialOptions);
  let owned = !initialOptions.engine;
  let options: ResolvedOptions = {
    ...initialOptions,
    engine: initialOptions.engine ?? new ChatEngine(initialOptions),
  };
  if (initialOptions.engine) {
    const config: Partial<import("../types").ChatConfig> = {};
    for (const key of [
      "data",
      "actions",
      "optimistic",
      "conversationTitle",
      "maxFileSize",
      "allowedMimeTypes",
    ] as const)
      if (key in initialOptions)
        Object.assign(config, { [key]: initialOptions[key] });
    if (Object.keys(config).length)
      void initialOptions.engine.updateConfig(config).catch((error) => {
        initialOptions.onError?.(
          error instanceof Error ? error : new Error(errorText(error)),
        );
      });
  }
  validateAppearance(options.appearance);
  validateBranding(options.branding);
  if (options.language !== undefined && !isLanguageCode(options.language))
    throw new Error("Unsupported language code");
  let view = createChatView(host, options),
    destroyed = false;
  if (owned) void options.engine.initialize();
  return {
    get engine() {
      return options.engine;
    },
    get element() {
      return view.element;
    },
    async updateOptions(patch) {
      if (destroyed) return;
      assertDataOnly(patch);
      if (patch.language !== undefined && !isLanguageCode(patch.language))
        throw new Error("Unsupported language code");
      if (patch.appearance) validateAppearance(patch.appearance);
      if (patch.branding) validateBranding(patch.branding);
      const old = options;
      if (patch.engine && patch.engine !== old.engine) {
        if (owned) old.engine.dispose();
        owned = false;
      }
      options = {
        ...options,
        ...patch,
        engine: patch.engine ?? options.engine,
      };
      const config: Partial<import("../types").ChatConfig> = {};
      for (const key of [
        "data",
        "actions",
        "optimistic",
        "conversationTitle",
        "maxFileSize",
        "allowedMimeTypes",
      ] as const)
        if (key in patch) Object.assign(config, { [key]: patch[key] });
      if (Object.keys(config).length) await options.engine.updateConfig(config);
      const stateKeys = [
        "data",
        "actions",
        "optimistic",
        "conversationTitle",
        "maxFileSize",
        "allowedMimeTypes",
      ];
      if (
        (Object.keys(patch) as (keyof WidgetOptions)[]).some(
          (key) =>
            !stateKeys.includes(key) &&
            (([
              "translations",
              "branding",
              "appearance",
              "filePreview",
            ].includes(key) &&
              patch[key] !== undefined) ||
              options[key] !== old[key]),
        )
      ) {
        const state = view.getState();
        view.destroy();
        view = createChatView(host, options);
        view.restoreState({ ...state, theme: patch.theme ?? state.theme });
      }
    },
    setTheme(theme) {
      options.theme = theme;
      view.setTheme(theme);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      view.destroy();
      if (owned) options.engine.dispose();
    },
  };
}
