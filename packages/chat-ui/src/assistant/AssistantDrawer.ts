import { effortSelector } from "../components/EffortSelector";
import { HeaderLayout } from "./HeaderLayout";
import { LauncherPosition } from "./LauncherPosition";
import { messageItem } from "../components/MessageItem";
import { AttachmentViewer } from "../components/preview/AttachmentViewer";
import { createTranslator } from "../i18n";
import { applyAppearance } from "../components/branding";
import chatCss from "../styles/chat.scss?inline";
import css from "./assistant.scss?inline";
import type {
  AssistantOptions,
  AssistantMessage,
  AssistantConversation,
} from "./types";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
  className = "",
) {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function btn(label: string, action: () => void, text = label) {
  const node = el("button", text);
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.title = label;
  node.onclick = action;
  return node;
}
export class AssistantDrawer {
  readonly element = el("div");
  readonly root: ShadowRoot;
  readonly panel = el("section", "", "panel");
  readonly input = el("textarea");
  readonly messages = el("div", "", "messages");
  readonly history = el("section", "", "history");
  readonly usageLabel = el("div", "", "usage-label");
  readonly status = el("div", "", "status");
  readonly search = el("input");
  readonly historyRows = el("div");
  private welcome = el("div", "", "welcome");
  readonly sendButton: HTMLButtonElement;
  readonly stopButton: HTMLButtonElement;
  readonly launcher: HTMLButtonElement;
  onRetry?: (id: string) => void;
  private viewer?: AttachmentViewer;
  onOpen?: () => void;
  onAttach?: (file: File) => void;
  readonly documentList = el("div", "", "document-list");
  onSend?: (text: string) => void;
  onEffort?: (value: import("../types").ModelEffort) => void;
  readonly effort = effortSelector((value) => this.onEffort?.(value));
  onStop?: () => void;
  onNew?: () => void;
  onSearch?: (query: string) => void;
  onSelect?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  onPin?: (id: string, pinned: boolean) => void;
  onEarlier?: () => void;
  onClear?: () => void;
  private launcherPosition: LauncherPosition;
  private headerLayout: HeaderLayout;
  private opened = false;
  private busy = false;
  private previous?: Element | null;
  private media = matchMedia("(prefers-color-scheme: dark)");
  private viewport = matchMedia("(min-width: 701px)");
  private originalMargin: string;
  private originalWidth: string;
  private width: number;
  private lastDockWidth = -1;
  private lastViewportWidth = -1;
  private separator = el("div", "", "dock-separator");
  private dragStart?: { x: number; width: number };
  private target?: HTMLElement;
  private pendingConfirm?: (value: boolean) => void;
  private disposeConfirm?: () => void;
  private abortLifetime = new AbortController();
  private readonly t: ReturnType<typeof createTranslator>;
  constructor(readonly options: AssistantOptions) {
    this.t = createTranslator(options.language ?? "en", options.translations);
    const t = this.t;
    const assistantName =
      options.title ?? options.branding?.assistantName ?? t("assistant");
    this.width = options.width ?? 360;
    try {
      const stored = Number(localStorage.getItem(this.widthKey));
      if (stored >= 280 && stored <= 1200) this.width = stored;
    } catch {
      /* Storage may be blocked. */
    }
    this.element.dataset.aiIgnore = "";
    this.element.dataset.aiAssistant = "";
    this.root = this.element.attachShadow({ mode: "open" });
    const style = el("style");
    style.textContent = chatCss + "\n" + css;
    this.launcher = btn("Open AI assistant", () => this.toggle(), "✦");
    this.launcher.className = "launcher";
    this.panel.dataset.mode = options.mode ?? "overlay";
    this.panel.dataset.chrome = String(!!options.appearance?.chrome);
    for (const [name, value] of Object.entries({
      "--brand-primary": options.appearance?.primary ?? "#313b47",
      "--brand-accent": options.appearance?.accent ?? "#dbe120",
      "--assistant-background":
        options.appearance?.colors?.background ?? "#ffffff",
      "--assistant-surface": options.appearance?.colors?.surface ?? "#f7fafc",
      "--assistant-text": options.appearance?.colors?.text ?? "#313b47",
      "--assistant-muted": options.appearance?.colors?.muted ?? "#718096",
      "--assistant-hover": options.appearance?.colors?.primarySoft ?? "#edf2f7",
      "--assistant-border": options.appearance?.colors?.border ?? "#e2e8f0",
      "--assistant-button-text":
        options.appearance?.colors?.buttonText ?? "#ffffff",
      "--assistant-chrome-bg":
        options.appearance?.chrome?.background ?? "#313b47",
      "--assistant-chrome-text": options.appearance?.chrome?.text ?? "#ffffff",
      "--assistant-chrome-muted":
        options.appearance?.chrome?.muted ?? "#cbd5e0",
      "--assistant-chrome-border":
        options.appearance?.chrome?.border ?? "#4a5568",
      "--assistant-chrome-active-bg":
        options.appearance?.chrome?.activeBackground ?? "#dbe120",
      "--assistant-chrome-active-text":
        options.appearance?.chrome?.activeText ?? "#313b47",
      "--assistant-font":
        options.appearance?.fontFamily ?? "system-ui, sans-serif",
    }))
      this.element.style.setProperty(name, value);
    const logo = () => {
      const image = el("img");
      image.src = options.branding?.logoUrl ?? "";
      image.alt = options.branding?.logoAlt ?? "";
      image.className = "brand-logo";
      return image;
    };
    if (options.branding?.logoUrl) this.launcher.replaceChildren(logo());
    this.launcher.setAttribute("aria-expanded", "false");
    this.launcher.setAttribute("aria-controls", "ai-assistant-drawer");
    this.panel.classList.add("chat-sdk", "assistant-view");
    applyAppearance(this.panel, {
      fontFamily: options.appearance?.fontFamily,
      colors: options.appearance?.colors,
      chrome: options.appearance?.chrome,
    });
    this.viewer = new AttachmentViewer(this.panel, undefined, t);
    this.panel.id = "ai-assistant-drawer";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-label", assistantName);
    this.panel.inert = true;
    const header = el("header");
    const brand = el("div", "", "brand");
    if (options.branding?.logoUrl) brand.append(logo());
    brand.append(this.usageLabel);
    brand.append(el("strong", assistantName));
    header.append(
      brand,
      btn(
        "History",
        () => {
          this.history.hidden = !this.history.hidden;
          if (!this.history.hidden) {
            this.onSearch?.(this.search.value);
            this.search.focus();
          }
        },
        "◷",
      ),
      btn(
        "New chat",
        () => {
          this.onNew?.();
          this.history.hidden = true;
          this.input.focus();
        },
        "＋",
      ),
      btn("Close assistant", () => this.close(), "×"),
    );
    this.history.hidden = true;
    this.search.type = "search";
    this.search.placeholder = "Search conversations";
    this.search.setAttribute("aria-label", "Search conversations");
    this.search.oninput = () => this.onSearch?.(this.search.value);
    this.history.append(
      this.search,
      this.historyRows,
      btn("Clear all history", () => this.onClear?.()),
    );
    this.messages.setAttribute("role", "log");
    this.messages.setAttribute("aria-label", "Messages");
    this.messages.setAttribute("aria-live", "polite");
    const welcome = this.welcome;
    if (options.branding?.logoUrl) welcome.append(logo());
    welcome.append(
      el("h2", options.branding?.welcomeTitle ?? t("emptyTitle")),
      el("p", options.branding?.welcomeDescription ?? t("emptyDescription")),
    );
    this.messages.append(welcome);
    this.status.setAttribute("role", "status");
    const form = el("form");
    this.input.rows = 2;
    this.input.placeholder = t("placeholder");
    this.input.setAttribute("aria-label", t("message"));
    this.input.maxLength = 12000;
    this.input.onkeydown = (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    };
    this.sendButton = btn("Send", () => form.requestSubmit(), "↑");
    this.stopButton = btn("Stop", () => this.onStop?.(), "■ Stop");
    this.stopButton.hidden = true;
    form.onsubmit = (event) => {
      event.preventDefault();
      if (this.busy || !this.input.value.trim() || !this.onSend) return;
      const text = this.input.value.trim();
      this.input.value = "";
      this.onSend(text);
    };
    const controls = el("div", "", "composer-controls");
    if (options.documents) {
      const picker = el("input");
      picker.type = "file";
      picker.accept =
        ".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv,.json,.docx,.xlsx,.pptx";
      picker.multiple = true;
      picker.hidden = true;
      picker.onchange = () => {
        for (const file of Array.from(picker.files ?? []))
          this.onAttach?.(file);
        picker.value = "";
      };
      controls.append(
        btn("Attach files", () => picker.click(), "+ File"),
        picker,
      );
    }
    this.effort.element.hidden = !options.agent?.readOnly;
    controls.append(this.effort.element);
    controls.append(this.stopButton, this.sendButton);
    form.append(this.documentList, this.input, controls);
    this.panel.append(header, this.history, this.messages, this.status, form);
    this.separator.tabIndex = 0;
    this.separator.setAttribute("role", "separator");
    this.separator.setAttribute("aria-label", "Resize assistant");
    this.separator.setAttribute("aria-orientation", "vertical");
    this.separator.setAttribute("aria-valuemin", "280");
    this.separator.setAttribute(
      "aria-valuemax",
      String(options.maxWidth ?? 900),
    );
    this.separator.addEventListener("pointerdown", (event) => {
      this.dragStart = { x: event.clientX, width: this.width };
      this.separator.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    this.separator.addEventListener("pointermove", (event) => {
      if (this.dragStart) {
        this.width = this.clampWidth(
          this.dragStart.width + event.clientX - this.dragStart.x,
        );
        this.layout();
      }
    });
    this.separator.addEventListener("pointerup", () => {
      this.saveWidth();
      this.dragStart = undefined;
    });
    this.separator.addEventListener("lostpointercapture", () => {
      this.dragStart = undefined;
    });
    this.separator.addEventListener("keydown", (event) => {
      if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        this.width = this.clampWidth(
          this.width + (event.key === "ArrowRight" ? 16 : -16),
        );
        this.layout();
        this.saveWidth();
      }
    });
    this.panel.append(this.separator);
    this.root.append(style, this.launcher, this.panel);
    this.target =
      options.pushTarget ??
      document.querySelector<HTMLElement>("#__nuxt, #app") ??
      undefined;
    this.originalMargin = this.target?.style.marginLeft ?? "";
    this.originalWidth = this.target?.style.width ?? "";
    window.addEventListener("resize", this.layout, {
      signal: this.abortLifetime.signal,
    });
    document.body.append(this.element);
    this.headerLayout = new HeaderLayout(this.panel, options.header);
    this.launcherPosition = new LauncherPosition(
      this.launcher,
      options.launcher?.storageKey ??
        `chat-ui-sdk:launcher-position:${options.userId ?? "default"}`,
    );
    document.addEventListener("keydown", this.keydown, {
      signal: this.abortLifetime.signal,
    });
    this.media.addEventListener("change", this.theme);
    this.viewport.addEventListener("change", this.layout);
    this.theme();
    this.layout();
  }
  private theme = () => {
    this.panel.dataset.theme =
      this.options.theme === "auto" || !this.options.theme
        ? this.media.matches
          ? "dark"
          : "light"
        : this.options.theme;
  };
  private get widthKey() {
    return (
      this.options.widthStorageKey ??
      `chat-ui-sdk:drawer-width:${this.options.userId ?? "default"}`
    );
  }
  private saveWidth() {
    try {
      localStorage.setItem(this.widthKey, String(this.width));
    } catch {
      /* Optional persistence. */
    }
  }
  private clampWidth(value: number) {
    return Math.max(
      this.options.minWidth ?? 280,
      Math.min(this.options.maxWidth ?? 900, window.innerWidth - 64, value),
    );
  }
  private layout = () => {
    if (this.viewport.matches) this.width = this.clampWidth(this.width);
    const docked = this.options.mode === "push" && this.viewport.matches;
    const width = this.opened && docked ? this.width : 0;
    this.panel.style.setProperty("--dock-width", `${this.width}px`);
    this.separator.setAttribute("aria-valuenow", String(this.width));
    this.separator.hidden =
      !this.viewport.matches || this.options.resizable === false;
    if (this.target && this.options.mode === "push") {
      this.target.style.marginLeft = width ? `${width}px` : this.originalMargin;
      this.target.style.width = width
        ? `calc(100% - ${width}px)`
        : this.originalWidth;
    }
    this.panel.setAttribute("role", docked ? "complementary" : "dialog");
    if (docked) this.panel.removeAttribute("aria-modal");
    else this.panel.setAttribute("aria-modal", "true");
    if (
      this.lastDockWidth !== width ||
      this.lastViewportWidth !== window.innerWidth
    ) {
      this.lastDockWidth = width;
      this.lastViewportWidth = window.innerWidth;
      try {
        this.options.onEvent?.({
          type: "drawer_layout",
          width,
          open: this.opened,
          mode: this.options.mode ?? "overlay",
        });
      } catch {
        /* Host observers must not interrupt layout. */
      }
      window.dispatchEvent(new Event("resize"));
    }
  };
  private keydown = (event: KeyboardEvent) => {
    if (
      !event.isTrusted ||
      this.element.hidden ||
      this.viewer?.currentAttachment
    )
      return;
    const shortcut = (this.options.shortcut ?? "mod+k")
      .toLowerCase()
      .split("+");
    const mod = shortcut.includes("mod");
    if (
      event.key.toLowerCase() === shortcut.at(-1) &&
      (mod
        ? event.ctrlKey || event.metaKey
        : event.ctrlKey === shortcut.includes("ctrl") &&
          event.metaKey === shortcut.includes("meta")) &&
      event.shiftKey === shortcut.includes("shift") &&
      event.altKey === shortcut.includes("alt")
    ) {
      event.preventDefault();
      this.toggle();
      return;
    }
    if (!this.opened) return;
    const usage = this.root.querySelector<HTMLElement>(
      "[popover]:popover-open",
    );
    if (usage && event.key === "Escape") {
      usage.hidePopover();
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (this.pendingConfirm) this.pendingConfirm(false);
      else this.close();
    }
    if (event.key === "Tab") {
      if (
        this.options.mode === "push" &&
        this.viewport.matches &&
        !this.root.activeElement &&
        !this.pendingConfirm
      )
        return;
      const container = this.root.querySelector(".confirmation") ?? this.panel;
      const nodes = Array.from(
        container.querySelectorAll<HTMLElement>(
          "button, input, textarea, a[href], [tabindex='0']",
        ),
      ).filter(
        (n) =>
          !n.hidden &&
          !n.closest("[hidden]") &&
          !n.matches(":disabled") &&
          n.getClientRects().length,
      );
      const current = this.root.activeElement;
      if (!nodes.length) return;
      if (
        event.shiftKey &&
        (current === nodes[0] || !nodes.includes(current as HTMLElement))
      ) {
        event.preventDefault();
        nodes.at(-1)?.focus();
      } else if (
        !event.shiftKey &&
        (current === nodes.at(-1) || !nodes.includes(current as HTMLElement))
      ) {
        event.preventDefault();
        nodes[0].focus();
      }
    }
  };
  configurePreview(options: import("../types").FilePreviewOptions) {
    this.viewer?.close();
    this.viewer = new AttachmentViewer(this.panel, options, this.t);
  }
  previewAttachment(attachment: import("../types").Attachment) {
    this.viewer?.open(attachment);
  }
  open() {
    if (this.opened) return;
    this.previous = document.activeElement;
    while (this.previous?.shadowRoot?.activeElement)
      this.previous = this.previous.shadowRoot.activeElement;
    this.opened = true;
    this.onOpen?.();
    this.panel.inert = false;
    this.panel.classList.add("open");
    this.launcher.setAttribute("aria-expanded", "true");
    this.layout();
    const pending = this.panel.querySelector<HTMLButtonElement>(
      ".confirmation button",
    );
    if (pending) pending.focus();
    else this.input.focus();
  }
  close() {
    this.effort.close();
    this.viewer?.close();
    this.root
      .querySelectorAll<HTMLElement>("[popover]:popover-open")
      .forEach((node) => node.hidePopover());
    // Hiding the view does not settle confirmations or cancel the turn.
    this.opened = false;
    this.panel.classList.remove("open");
    this.panel.inert = true;
    this.launcher.setAttribute("aria-expanded", "false");
    this.layout();
    if (this.previous instanceof HTMLElement && this.previous.isConnected)
      this.previous.focus();
    else this.launcher.focus();
  }
  toggle() {
    if (this.opened) this.close();
    else this.open();
  }
  setBusy(busy: boolean) {
    this.busy = busy;
    this.launcher.dataset.busy = String(busy);
    this.stopButton.hidden = !busy;
    this.sendButton.hidden = busy;
  }
  renderMessages(items: AssistantMessage[], earlier = false) {
    const oldHeight = this.messages.scrollHeight,
      oldTop = this.messages.scrollTop;
    // Activity logs the user opened stay open across redraws.
    const open = new Set(
      [...this.messages.querySelectorAll<HTMLElement>("[data-message-id]")]
        .filter((node) => node.querySelector("details")?.open)
        .map((node) => node.dataset.messageId),
    );
    this.messages.replaceChildren();
    if (!items.length && !earlier) this.messages.append(this.welcome);
    if (earlier)
      this.messages.append(
        btn("Load earlier messages", () => this.onEarlier?.()),
      );
    for (const message of items)
      this.messages.append(this.messageNode(message, open.has(message.id)));
    if (oldHeight - oldTop - this.messages.clientHeight < 100 || !oldTop)
      this.messages.scrollTop = this.messages.scrollHeight;
    else this.messages.scrollTop = oldTop;
  }
  /** Redraws one message in place (the streaming one); false when it is not on screen. */
  updateMessage(message: AssistantMessage) {
    const node = [
      ...this.messages.querySelectorAll<HTMLElement>("[data-message-id]"),
    ].find((item) => item.dataset.messageId === message.id);
    if (!node) return false;
    const stick =
      this.messages.scrollHeight -
        this.messages.scrollTop -
        this.messages.clientHeight <
      100;
    node.replaceWith(
      this.messageNode(message, !!node.querySelector("details")?.open),
    );
    if (stick) this.messages.scrollTop = this.messages.scrollHeight;
    return true;
  }
  private messageNode(message: AssistantMessage, logOpen: boolean) {
    const article = messageItem(
      {
        ...message,
        conversationId: "",
        status: message.status === "interrupted" ? "cancelled" : message.status,
        attachments: message.attachments ?? [],
      },
      () => this.onRetry?.(message.id),
      (error) => {
        this.status.textContent =
          error instanceof Error ? error.message : "Unable to complete action";
      },
      (attachment) => this.viewer?.open(attachment),
      this.t,
      this.options.language ?? "en",
      {
        ...this.options.branding,
        assistantName:
          this.options.title ??
          this.options.branding?.assistantName ??
          this.t("assistant"),
      },
      !this.busy,
    );
    article.classList.add(message.role);
    article.dataset.messageId = message.id;
    if (message.actions?.length) {
      const log = el("details");
      log.open = logOpen;
      log.append(el("summary", "Activity"));
      message.actions.forEach((action) => log.append(el("p", action)));
      article.append(log);
    }
    if (message.status === "interrupted")
      article.append(el("small", "Stopped · Response interrupted"));
    if (message.status === "failed")
      article.append(el("small", "Could not finish · You can try again"));
    return article;
  }
  scrollToEnd() {
    this.messages.scrollTop = this.messages.scrollHeight;
  }
  renderHistory(items: AssistantConversation[], active?: string) {
    this.historyRows.replaceChildren();
    let previous = "";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (const item of items) {
      const age =
        (today.getTime() - new Date(item.updatedAt).getTime()) / 86400000;
      const group = item.pinned
        ? "Pinned"
        : age < 0
          ? "Today"
          : age < 1
            ? "Yesterday"
            : age < 7
              ? "Previous 7 days"
              : "Older";
      if (group !== previous) {
        this.historyRows.append(el("h3", group));
        previous = group;
      }
      const row = el("div", "", "history-row");
      const select = btn(item.title, () => {
        this.onSelect?.(item.id);
        this.history.hidden = true;
      });
      select.className = "history-title";
      select.setAttribute("aria-current", String(active === item.id));
      row.append(
        select,
        btn(
          "Rename " + item.title,
          () => {
            const title = window.prompt("Conversation title", item.title);
            if (title?.trim()) this.onRename?.(item.id, title.trim());
          },
          "✎",
        ),
        btn(
          (item.pinned ? "Unpin " : "Pin ") + item.title,
          () => this.onPin?.(item.id, !item.pinned),
          item.pinned ? "◆" : "◇",
        ),
        btn("Delete " + item.title, () => this.onDelete?.(item.id), "×"),
      );
      this.historyRows.append(row);
    }
    if (!items.length) this.historyRows.append(el("p", "No conversations yet"));
  }
  confirm(message: string, signal?: AbortSignal): Promise<boolean> {
    this.pendingConfirm?.(false);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const box = el("div", "", "confirmation");
      box.setAttribute("role", "alertdialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", "Confirm assistant action");
      const done = (value: boolean) => {
        box.remove();
        signal?.removeEventListener("abort", abort);
        this.pendingConfirm = undefined;
        this.disposeConfirm = undefined;
        this.launcher.classList.remove("needs-confirmation");
        this.launcher.title = "Open AI assistant";
        if (this.opened) this.input.focus();
        resolve(value);
      };
      const abort = () => done(false);
      this.pendingConfirm = done;
      this.disposeConfirm = abort;
      const cancel = btn("Decline", () => done(false));
      box.append(
        el("strong", "Allow this action?"),
        el("p", message),
        cancel,
        btn("Allow", () => done(true)),
      );
      this.panel.append(box);
      this.launcher.classList.add("needs-confirmation");
      this.launcher.title =
        "Your confirmation is needed. Open the assistant to continue.";
      signal?.addEventListener("abort", abort, { once: true });
      if (this.opened) cancel.focus();
    });
  }
  destroy() {
    this.viewer?.close();
    this.onStop?.();
    this.launcherPosition.destroy();
    this.headerLayout.destroy();
    this.disposeConfirm?.();
    this.abortLifetime.abort();
    this.media.removeEventListener("change", this.theme);
    this.viewport.removeEventListener("change", this.layout);
    if (this.target && this.options.mode === "push") {
      this.target.style.marginLeft = this.originalMargin;
      this.target.style.width = this.originalWidth;
    }
    this.options.onEvent?.({
      type: "drawer_layout",
      width: 0,
      open: false,
      mode: this.options.mode ?? "overlay",
    });
    this.element.remove();
    window.dispatchEvent(new Event("resize"));
  }
}
export function mountAssistantDrawer(options: AssistantOptions) {
  return new AssistantDrawer(options);
}
