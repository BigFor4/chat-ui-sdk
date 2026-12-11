import { effortSelector } from "./EffortSelector";
import { openAnchoredPopover } from "./dom";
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
import { confirmDialog, conversationDialog } from "./ConversationDialog";
import { renderUsageMeter } from "./UsageMeter";
import { messageItem } from "./MessageItem";
import css from "../styles/chat.scss?inline";
interface ViewState {
  focus: boolean;
  start: number;
  end: number;
  scroll: number;
  sidebar: boolean;
  search?: string;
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
  shell.classList.toggle(
    "chat-history-open",
    matchMedia("(min-width: 701px)").matches,
  );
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
  const toggleHistory = button(
    t("toggleHistory"),
    () => {
      shell.classList.toggle("chat-history-open");
      toggleHistory.setAttribute(
        "aria-expanded",
        String(shell.classList.contains("chat-history-open")),
      );
    },
    "◫",
  );
  toggleHistory.classList.add("chat-history-toggle");
  toggleHistory.setAttribute(
    "aria-expanded",
    String(shell.classList.contains("chat-history-open")),
  );
  const sidebarTop = element("div", "chat-sidebar-top");
  sidebarTop.append(brand, toggleHistory);
  const createButton = button(
    t("newConversation"),
    () => {
      run(() => engine.create());
      if (matchMedia("(max-width: 700px)").matches)
        shell.classList.remove("chat-history-open");
    },
    `＋  ${t("newConversation")}`,
  );
  createButton.classList.add("chat-new-conversation");
  const search = element("input", "chat-history-search");
  search.type = "search";
  search.placeholder = t("searchConversations");
  search.setAttribute("aria-label", t("searchConversations"));
  search.oninput = () => render();
  const searchButton = button(
    t("searchConversations"),
    () => {
      shell.classList.add("chat-history-open");
      search.focus();
    },
    "⌕",
  );
  searchButton.classList.add("chat-search-button");
  const searchIcon = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  searchIcon.setAttribute("viewBox", "0 0 24 24");
  searchIcon.setAttribute("aria-hidden", "true");
  searchIcon.classList.add("chat-search-icon");
  const searchPath = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "path",
  );
  searchPath.setAttribute(
    "d",
    "m20 20-4.2-4.2m1.7-5.3a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  );
  searchPath.setAttribute("fill", "none");
  searchPath.setAttribute("stroke", "currentColor");
  searchPath.setAttribute("stroke-width", "1.8");
  searchPath.setAttribute("stroke-linecap", "round");
  searchIcon.append(searchPath);
  searchButton.replaceChildren(searchIcon);
  const sidebarFooter = element("div", "chat-sidebar-footer");
  sidebar.append(
    sidebarTop,
    createButton,
    searchButton,
    search,
    element("div", "chat-section-label", t("conversations")),
    history,
    sidebarFooter,
  );
  const main = element("main", "chat-main"),
    header = element("header", "chat-header");
  const heading = element("strong", "", options.title ?? t("workspace"));
  const connection = element("span", "chat-header-status");
  header.append(heading, connection);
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
      engine.loading ||
      !!engine.selectingId ||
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
  const effort = effortSelector((value) =>
    engine.config.actions?.setEffort?.(value),
  );
  toolbar.append(upload, custom, effort.element, send);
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
  const quota = element("div", "chat-usage");
  const filesPane = element("details", "chat-conversation-files");
  let filesSignature = "";
  sidebarFooter.append(quota);
  if (engine.config.actions?.logout || engine.config.actions?.backToHome) {
    sidebarFooter.classList.add("chat-account-footer");
    const menu = element("div", "chat-usage-popover chat-account-menu");
    menu.popover = "auto";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Account");
    menu.id = "chat-account-" + crypto.randomUUID();
    const account = button("Account menu", () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
      else {
        openAnchoredPopover(menu, account, 200);
        menu.querySelector<HTMLButtonElement>("button")?.focus();
      }
    });
    account.classList.add("chat-account-button");
    account.replaceChildren(brandMark(options.branding, "chat-account-logo"));
    account.title = options.branding?.userName || "Account";
    account.setAttribute("aria-haspopup", "menu");
    account.setAttribute("aria-controls", menu.id);
    account.setAttribute("aria-expanded", "false");
    menu.addEventListener("toggle", () =>
      account.setAttribute(
        "aria-expanded",
        String(menu.matches(":popover-open")),
      ),
    );
    if (engine.config.actions.backToHome) {
      const home = button(
        "Back to home",
        () => {
          menu.hidePopover();
          run(async () => {
            await engine.config.actions?.backToHome?.();
          });
        },
        "Back to home",
      );
      home.setAttribute("role", "menuitem");
      menu.append(home);
    }
    if (engine.config.actions.logout) {
      const logout = button(
        "Log out",
        () => {
          menu.hidePopover();
          run(async () => {
            logout.disabled = true;
            try {
              await engine.config.actions?.logout?.();
            } finally {
              logout.disabled = false;
            }
          });
        },
        "Log out",
      );
      logout.setAttribute("role", "menuitem");
      menu.append(logout);
    }
    menu.onkeydown = (event) => {
      const items = Array.from(
        menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
      );
      const active =
        menu.getRootNode() instanceof ShadowRoot
          ? (menu.getRootNode() as ShadowRoot).activeElement
          : document.activeElement;
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const index = items.indexOf(active as HTMLButtonElement);
        items[
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length
        ]?.focus();
      }
    };
    sidebarFooter.prepend(account);
    sidebarFooter.append(menu);
  } else
    sidebarFooter.append(
      element(
        "span",
        "chat-sidebar-footer-label",
        options.branding?.sidebarText ?? t("sidebarFooter"),
      ),
    );

  main.append(header, list, status, filesPane, composer, footer);
  shell.append(sidebar, main);
  let renderedMessages = "",
    renderedHistory = "",
    renderedAttachments = "";
  function render(): void {
    effort.element.hidden =
      !engine.config.data?.effort || !engine.config.actions?.setEffort;
    effort.setValue(engine.config.data?.effort ?? "low");
    effort.trigger.disabled = !!options.disabled;
    renderUsageMeter(quota, engine.config.data?.usage, () => {
      if (engine.config.actions?.refreshUsage)
        run(engine.config.actions.refreshUsage);
    });
    const files = engine.config.data?.files ?? [];
    const currentFiles = JSON.stringify([
      files,
      engine.busy,
      !!engine.config.actions?.removeFile,
    ]);
    if (currentFiles !== filesSignature) {
      filesSignature = currentFiles;
      filesPane.replaceChildren();
      filesPane.hidden = !files.length;
      filesPane.append(
        element("summary", "", `Files in this chat (${files.length})`),
      );
      for (const file of files) {
        const open = button(
          t("preview", { name: file.name }),
          () => viewer.open(file),
          file.name,
        );
        open.classList.add("chat-file");
        const row = element("span", "chat-file-row");
        row.append(open);
        if (engine.config.actions?.removeFile) {
          const remove = button(
            t("remove", { name: file.name }),
            () => {
              remove.disabled = true;
              run(async () => {
                try {
                  await engine.config.actions!.removeFile!(file.id);
                } finally {
                  remove.disabled = false;
                }
              });
            },
            "×",
          );
          remove.classList.add("chat-file-remove");
          remove.disabled = engine.busy;
          row.append(remove);
        }
        filesPane.append(row);
      }
    }
    connection.textContent = engine.busy
      ? `● ${engine.config.data?.progress || t("generating")}`
      : "";
    createButton.disabled =
      !engine.config.actions?.createConversation || engine.creating;
    toggleHistory.setAttribute(
      "aria-expanded",
      String(shell.classList.contains("chat-history-open")),
    );
    const conversations = JSON.stringify([
      engine.history.items,
      engine.activeId,
      engine.history.cursor,
      engine.history.loading,
      engine.selectingId,
      search.value,
      !!engine.config.actions?.renameConversation,
      !!engine.config.actions?.deleteConversation,
      engine.config.data?.historyLoading,
      engine.config.data?.historyError,
    ]);
    if (conversations !== renderedHistory) {
      renderedHistory = conversations;
      history.replaceChildren();
      if (engine.config.data?.historyLoading) {
        const loading = element(
          "p",
          "chat-history-empty",
          "Loading your conversations…",
        );
        loading.setAttribute("role", "status");
        history.append(loading);
      }
      if (engine.config.data?.historyError) {
        const warning = element("div", "chat-history-error");
        warning.setAttribute("role", "alert");
        warning.append(element("p", "", engine.config.data.historyError));
        if (engine.config.actions?.refreshHistory)
          warning.append(
            button(
              "Retry loading conversations",
              () => run(engine.config.actions!.refreshHistory!),
              "Try again",
            ),
          );
        history.append(warning);
      }
      const query = search.value.trim().toLocaleLowerCase(language);
      for (const conversation of engine.history.items.filter((c) =>
        displayTitle(c.title).toLocaleLowerCase(language).includes(query),
      )) {
        const row = element(
          "div",
          `chat-history-row ${conversation.id === engine.activeId ? "is-active" : ""}`,
        );
        const historyTitle = button(displayTitle(conversation.title), () => {
          if (matchMedia("(max-width: 700px)").matches)
            shell.classList.remove("chat-history-open");
          run(() => engine.select(conversation.id));
        });
        historyTitle.title = conversation.title;
        row.append(historyTitle);
        row.append(
          button(
            t("rename", { name: displayTitle(conversation.title) }),
            () => {
              conversationDialog(
                shell,
                t,
                t("conversationTitle"),
                displayTitle(conversation.title),
                async (title) => {
                  await engine.history.rename(conversation.id, title);
                  engine.notify();
                },
              );
            },
            "✎",
          ),
          button(
            t("delete", { name: displayTitle(conversation.title) }),
            () =>
              confirmDialog(
                shell,
                t,
                t("delete", { name: displayTitle(conversation.title) }),
                t("confirmDelete", { name: displayTitle(conversation.title) }),
                t("confirm"),
                async () => engine.delete(conversation.id),
              ),
            "×",
          ),
        );
        const actions = row.querySelectorAll("button");
        actions[1].disabled = !engine.config.actions?.renameConversation;
        actions[2].disabled = !engine.config.actions?.deleteConversation;
        actions[1].hidden = !engine.config.actions?.renameConversation;
        actions[2].hidden = !engine.config.actions?.deleteConversation;
        if (conversation.id === engine.selectingId)
          row.setAttribute("aria-busy", "true");
        history.append(row);
      }
      if (!history.children.length)
        history.append(
          element("p", "chat-history-empty", t("noConversations")),
        );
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
    heading.title = conversationTitle ?? heading.textContent;
    const messages = engine.messages.list(engine.activeId);
    const signature = JSON.stringify([
      engine.activeId,
      messages,
      engine.loading,
      engine.selectingId,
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
      list.setAttribute(
        "aria-busy",
        String(engine.loading || !!engine.selectingId),
      );
      if (engine.loading || engine.selectingId) {
        const loading = element(
          "div",
          "chat-history-loading",
          t("loadingHistory"),
        );
        loading.setAttribute("role", "status");
        list.append(loading);
      } else if (!messages.length) {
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
      if (!engine.loading && !engine.selectingId)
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
        open.title = attachment.error
          ? `${attachment.name} — ${attachment.error}`
          : attachment.name;
        open.textContent = "";
        const url = safeUrl(attachment.previewUrl, true);
        if (url) {
          const img = element("img");
          img.src = url;
          img.alt = attachment.name;
          open.prepend(img);
        }
        if (attachment.status === "uploading") {
          const spinner = element("span", "chat-upload-spinner");
          spinner.setAttribute("aria-hidden", "true");
          open.append(spinner);
        }
        const filename = element(
          "span",
          "chat-attachment-name",
          attachment.name,
        );
        filename.title = open.title;
        open.append(filename);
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
      engine.loading ||
      !!engine.selectingId ||
      !engine.config.actions?.send ||
      (!engine.busy &&
        (!engine.activeId ||
          (!engine.draft.text.trim() && !engine.draft.attachments.length)));
    textarea.disabled =
      !!options.disabled ||
      engine.loading ||
      !!engine.selectingId ||
      !engine.activeId ||
      !engine.config.actions?.send;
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
        search: search.value,
        attachment: viewer.currentAttachment,
        theme: shell.dataset.theme as "light" | "dark",
      };
    },
    restoreState(state) {
      search.value = state.search ?? "";
      render();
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
