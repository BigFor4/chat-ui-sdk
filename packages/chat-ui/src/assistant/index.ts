import { AssistantDrawer } from "./AssistantDrawer";
import { AssistantTransport } from "./transport";
import {
  ServerHistory,
  IndexedDBHistory,
  type AssistantHistory,
} from "./history";
import { PageInspector } from "./snapshot";
import { ActionExecutor } from "./ActionExecutor";
import type {
  AssistantOptions,
  AssistantMessage,
  AssistantConversation,
} from "./types";
import { renderUsageMeter } from "../components/UsageMeter";
import type { ChatActions, ChatData, Attachment } from "../types";
export class AssistantController {
  private observers = new Set<(data: ChatData) => void>();
  private viewError?: string;
  private usage?: ChatData["usage"];
  private documentItems: (Attachment & { pages: number })[] = [];
  private pendingAttachments: Attachment[] = [];
  private fileQueue: Promise<unknown> = Promise.resolve();
  private fileAbort?: AbortController;
  private fileGeneration = 0;
  readonly drawer: AssistantDrawer;
  readonly transport: AssistantTransport;
  readonly history: AssistantHistory;
  readonly inspector: PageInspector;
  readonly executor: ActionExecutor;
  private lifetime = new AbortController();
  private turn?: AbortController;
  private runId?: string;
  private active?: AssistantConversation;
  private conversations: AssistantConversation[] = [];
  private messages: AssistantMessage[] = [];
  private messageCursor?: string;
  private query = "";
  private historyCache?: AssistantConversation[];
  private historyVersion = 0;
  private selectionVersion = 0;
  private disposed = false;
  constructor(readonly options: AssistantOptions) {
    this.inspector = new PageInspector(options.agent);
    this.transport = new AssistantTransport(options);
    this.history =
      options.storage === "local"
        ? new IndexedDBHistory(options)
        : new ServerHistory(this.transport, this.lifetime.signal);
    this.drawer = new AssistantDrawer(options);
    this.drawer.configurePreview(this.filePreview());
    this.executor = new ActionExecutor(
      this.inspector,
      options,
      (message, signal) => this.drawer.confirm(message, signal),
      (message) => {
        const assistant = this.messages.at(-1);
        if (assistant?.role === "assistant")
          (assistant.actions ??= []).push(message);
        this.drawer.status.textContent = "Working on: " + message;
        this.emit({ type: "action", message });
        this.render();
      },
    );
    this.drawer.onSend = (text) => this.task(() => this.send(text));
    this.drawer.onRetry = (id) => this.task(() => this.retryMessage(id));
    this.drawer.onOpen = () => {
      if (this.options.agent?.readOnly)
        this.task(async () => {
          this.updateUsage(
            await this.transport.json<NonNullable<ChatData["usage"]>>(
              this.options.endpoint.replace(/\/chat\/?$/, "/usage"),
            ),
          );
        });
    };
    this.drawer.onAttach = (file) =>
      this.task(async () => {
        await this.uploadDocument(file);
      });
    this.drawer.onStop = () => this.stop();
    this.drawer.onNew = () =>
      this.task(async () => {
        await this.createConversation();
      });
    this.drawer.onSearch = (query) =>
      this.task(() => this.searchHistory(query));
    this.drawer.onEarlier = () => this.task(() => this.earlier());
    this.drawer.onSelect = (id) => this.task(() => this.select(id));
    this.drawer.onRename = (id, title) =>
      this.task(async () => {
        await this.history.patch(id, { title: title.slice(0, 120) });
        await this.refresh();
      });
    this.drawer.onPin = (id, pinned) =>
      this.task(async () => {
        await this.history.patch(id, { pinned });
        await this.refresh();
      });
    this.drawer.onDelete = (id) =>
      this.task(async () => {
        if (id === this.active?.id) this.requireIdle();
        if (
          !(await this.drawer.confirm(
            "Delete this conversation? This cannot be undone.",
            this.lifetime.signal,
          ))
        )
          return;
        if (id === this.active?.id) {
          this.requireIdle();
          this.active = undefined;
          this.messages = [];
          this.render();
        }
        await this.history.delete(id);
        await this.refresh();
      });
    this.drawer.onClear = () =>
      this.task(async () => {
        this.requireIdle();
        if (
          !(await this.drawer.confirm(
            "Delete all your conversation history? This cannot be undone.",
            this.lifetime.signal,
          ))
        )
          return;
        this.requireIdle();
        await this.history.delete();
        this.active = undefined;
        this.messages = [];
        this.render();
        await this.refresh();
      });
    // Lazy history loading keeps initialization independent of backend readiness.
  }
  private emit(event: { type: string; [key: string]: unknown }) {
    try {
      this.options.onEvent?.(event);
    } catch {
      /* Host observers cannot break an active turn. */
    }
  }
  private task(action: () => Promise<void>) {
    void action().catch((error) => {
      if (!this.disposed) {
        this.drawer.status.textContent =
          error instanceof Error
            ? error.message
            : "Unable to complete the request";
        this.viewError = this.drawer.status.textContent;
        this.publish();
        this.emit({ type: "error", message: this.drawer.status.textContent });
      }
    });
  }
  private render() {
    if (!this.disposed) {
      this.drawer.renderMessages(this.messages, !!this.messageCursor);
      this.drawer.renderHistory(this.conversations, this.active?.id);
      this.publish();
    }
  }
  private async refresh(query = this.query) {
    this.query = query;
    const version = ++this.historyVersion;
    const items = await this.history.list(query);
    if (this.disposed || version !== this.historyVersion) return;
    this.conversations = items;
    this.historyCache = query ? undefined : items;
    this.drawer.renderHistory(this.conversations, this.active?.id);
    this.publish();
  }
  private async searchHistory(query: string) {
    this.query = query;
    if (!query && this.historyCache) {
      ++this.historyVersion;
      this.conversations = this.historyCache;
      this.drawer.renderHistory(this.conversations, this.active?.id);
      return;
    }
    await this.refresh(query);
  }
  private async earlier() {
    if (!this.active || !this.messageCursor || this.turn) return;
    const id = this.active.id,
      version = this.selectionVersion;
    const page = await this.history.messages(id, this.messageCursor);
    if (
      id !== this.active?.id ||
      version !== this.selectionVersion ||
      this.disposed
    )
      return;
    const top = this.drawer.messages.scrollTop,
      height = this.drawer.messages.scrollHeight;
    this.messages = [
      ...new Map(
        [...page.items, ...this.messages].map((m) => [m.id, m]),
      ).values(),
    ];
    this.messageCursor = page.cursor;
    this.render();
    this.drawer.messages.scrollTop =
      top + this.drawer.messages.scrollHeight - height;
  }
  private async select(id: string) {
    const version = ++this.selectionVersion;
    this.requireIdle();
    if (id !== this.active?.id) {
      this.documentItems = [];
      this.pendingAttachments = [];
      this.showDocuments();
    }
    const page = await this.history.messages(id);
    if (version !== this.selectionVersion || this.disposed) return;
    this.active = this.conversations.find((c) => c.id === id);
    this.messages = page.items;
    this.messageCursor = page.cursor;
    this.render();
    this.drawer.scrollToEnd();
    await this.loadDocuments();
  }
  private sending?: Promise<void>;
  private async send(text: string) {
    if (this.sending || this.disposed) return;
    this.sending = this.run(text);
    try {
      await this.sending;
    } finally {
      this.sending = undefined;
      this.publish();
    }
  }
  private async run(text: string) {
    const controller = new AbortController();
    this.turn = controller;
    this.drawer.setBusy(true);
    this.drawer.status.textContent = "";
    this.viewError = undefined;
    const requestId = crypto.randomUUID();
    let assistant: AssistantMessage | undefined;
    try {
      this.active ??= await this.history.create();
      controller.signal.throwIfAborted();
      const conversation = this.active;
      const prior = this.messages.slice(-40).map((m) => ({
        role: m.role,
        content: m.content,
        actions: m.actions,
        status: m.status,
        createdAt: m.createdAt,
      }));
      const attachments = this.pendingAttachments;
      this.pendingAttachments = [];
      this.messages.push({
        attachments,
        id: requestId + "-user",
        role: "user",
        content: text,
        status: "completed",
        createdAt: new Date().toISOString(),
      });
      assistant = {
        id: requestId + "-assistant",
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: new Date().toISOString(),
        actions: [],
      };
      this.messages.push(assistant);
      this.render();
      this.drawer.scrollToEnd();
      await this.history.save?.(
        conversation.id,
        this.messages.map((m) => ({
          ...m,
          status: m.status === "streaming" ? "interrupted" : m.status,
        })),
      );
      let steps = 0;
      await this.transport.stream(
        {
          requestId,
          attachmentIds: attachments.map((file) => file.id),
          conversationId: conversation.id,
          content: text,
          snapshot: this.inspector.snapshot(),
          agentEnabled: this.options.agent?.enabled === true,
          maxSteps: this.options.agent?.maxSteps ?? 25,
          ...(this.options.storage === "local"
            ? { storage: "local", history: prior }
            : {}),
        },
        controller.signal,
        async (event) => {
          this.emit(event);
          if (event.type === "activity") {
            assistant!.actions!.push(event.name + ": completed");
            this.drawer.status.textContent = "Reading: " + event.name;
            this.render();
          }
          if (event.type === "usage") {
            this.updateUsage(event.usage);
            if (event.usage.alert)
              this.emit({ type: "budget_alert", percent: event.usage.alert });
          }
          if (event.type === "message_start") this.runId = event.runId;
          if (event.type === "text_delta") {
            assistant!.content += event.text;
            this.render();
          }
          if (event.type === "message_end") assistant!.status = event.status;
          if (event.type === "tool_request") {
            if (++steps > (this.options.agent?.maxSteps ?? 25))
              throw new Error("AI reached the maximum number of tool steps");
            let result: unknown;
            try {
              result = await this.executor.execute(
                event.tool,
                controller.signal,
              );
            } catch (error) {
              controller.signal.throwIfAborted();
              result = {
                error: error instanceof Error ? error.message : "Tool failed",
                snapshot: this.inspector.snapshot(),
              };
            }
            controller.signal.throwIfAborted();
            await this.transport.json(
              this.runsEndpoint(event.runId, "tool-results"),
              {
                method: "POST",
                body: JSON.stringify({ toolUseId: event.tool.id, result }),
                signal: controller.signal,
              },
            );
          }
        },
      );
    } catch (error) {
      if (assistant)
        assistant.status =
          controller.signal.aborted ||
          (error instanceof Error &&
            "interrupted" in error &&
            error.interrupted)
            ? "interrupted"
            : "failed";
      if (!controller.signal.aborted) throw error;
    } finally {
      if (assistant && assistant.status === "streaming")
        assistant.status = "interrupted";
      let saveError: unknown;
      try {
        if (this.active && !this.disposed)
          await this.history.save?.(this.active.id, this.messages);
      } catch (error) {
        saveError = error;
      }
      this.turn = undefined;
      this.runId = undefined;
      if (!this.disposed) {
        this.drawer.setBusy(false);
        this.render();
        this.drawer.status.textContent = controller.signal.aborted
          ? "Stopped."
          : "";
        this.task(() => this.refresh());
      }
      if (saveError && !this.disposed) {
        this.drawer.status.textContent =
          "Could not save history on this device.";
        this.emit({ type: "error", message: this.drawer.status.textContent });
      }
    }
  }
  private runsEndpoint(id: string, action: string) {
    return (
      this.options.endpoint.replace(/\/chat\/?$/, "") +
      "/runs/" +
      encodeURIComponent(id) +
      "/" +
      action
    );
  }
  stop() {
    this.fileGeneration++;
    this.fileAbort?.abort(new DOMException("Stopped by user", "AbortError"));
    this.turn?.abort(new DOMException("Stopped by user", "AbortError"));
    if (this.runId)
      void this.transport
        .json(this.runsEndpoint(this.runId, "stop"), {
          method: "POST",
          body: "{}",
          signal: AbortSignal.timeout(5000),
        })
        .catch(() => {});
  }
  private requireIdle() {
    if (this.turn || this.sending || this.fileAbort)
      throw new Error(
        "A response is still running. Press Stop before switching or deleting this chat.",
      );
  }
  private data(): ChatData {
    const id = this.active?.id ?? "__draft__";
    return {
      conversations: this.conversations.map((c) => ({
        ...c,
        ...(c.id === id ? { messageCount: this.messages.length } : {}),
      })),
      activeConversationId: id,
      messages: this.messages.map((m) => ({
        ...m,
        conversationId: id,
        attachments: m.attachments ?? [],
        status: m.status === "interrupted" ? "cancelled" : m.status,
      })),
      usage: this.usage,
      files: this.documentItems,
      messageCursor: this.messageCursor,
      generating: !!this.turn || !!this.fileAbort,
      error: this.viewError,
    };
  }
  private publish() {
    if (this.disposed) return;
    const data = this.data();
    for (const observer of this.observers) {
      try {
        observer(data);
      } catch {
        /* Isolate host rendering. */
      }
    }
  }
  subscribe(observer: (data: ChatData) => void) {
    this.observers.add(observer);
    observer(this.data());
    return () => {
      this.observers.delete(observer);
    };
  }
  async prepareFullPage() {
    await this.refresh("");
    await this.loadDocuments();
    if (this.options.agent?.readOnly)
      this.task(async () =>
        this.updateUsage(
          await this.transport.json<NonNullable<ChatData["usage"]>>(
            this.options.endpoint.replace(/\/chat\/?$/, "/usage"),
          ),
        ),
      );
  }

  private async refreshUsage() {
    this.updateUsage(
      await this.transport.json<NonNullable<ChatData["usage"]>>(
        this.options.endpoint.replace(/\/chat\/?$/, "/usage"),
      ),
    );
  }
  private updateUsage(usage: NonNullable<ChatData["usage"]>) {
    this.usage = usage;
    renderUsageMeter(this.drawer.usageLabel, usage, () =>
      this.task(() => this.refreshUsage()),
    );
    this.publish();
  }
  private async createConversation() {
    this.requireIdle();
    this.active = undefined;
    this.viewError = undefined;
    this.messages = [];
    this.messageCursor = undefined;
    this.documentItems = [];
    this.pendingAttachments = [];
    this.showDocuments();
    await this.refresh("");
    this.render();
    return {
      id: "__draft__",
      title: "New chat",
      transient: true,
      messageCount: 0,
    };
  }
  private showDocuments() {
    this.drawer.documentList.replaceChildren();
    for (const file of this.documentItems) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chat-file";
      button.textContent = file.name;
      button.setAttribute("aria-label", `Preview ${file.name}`);
      button.onclick = () => this.drawer.previewAttachment(file);
      this.drawer.documentList.append(button);
    }
  }
  private async loadDocuments() {
    if (!this.options.documents || !this.active) return;
    const id = this.active.id;
    const page = await this.transport.json<{
      items: (Attachment & { pages: number })[];
    }>(
      `${this.options.historyEndpoint ?? this.options.endpoint.replace(/\/chat\/?$/, "/conversations")}/${encodeURIComponent(id)}/documents`,
    );
    if (this.active?.id !== id) return;
    this.documentItems = page.items;
    this.showDocuments();
    this.publish();
  }
  filePreview(): import("../types").FilePreviewOptions {
    const load = async (
      attachment: Attachment,
      signal: AbortSignal,
      text = false,
    ) => {
      if (!attachment.url) throw new Error("File unavailable");
      const url = new URL(attachment.url, location.href),
        endpoint = new URL(this.options.endpoint, location.href);
      if (
        url.origin !== endpoint.origin ||
        !url.pathname.startsWith(
          endpoint.pathname.replace(/\/chat\/?$/, "/conversations/"),
        )
      )
        throw new Error("Untrusted file URL");
      if (text) url.pathname = url.pathname.replace(/\/content$/, "/text");
      return this.transport.request(url.href, { signal });
    };
    return {
      loadFile: async (attachment, signal) =>
        (await load(attachment, signal)).blob(),
      render: async ({ attachment, container, signal }) => {
        if (!attachment.name.toLowerCase().endsWith(".pptx")) return false;
        const response = await load(attachment, signal, true);
        const pre = document.createElement("pre");
        pre.className = "chat-preview-text";
        pre.textContent = await response.text();
        container.replaceChildren(pre);
        return true;
      },
    };
  }
  private async retryMessage(id: string) {
    this.requireIdle();
    const index = this.messages.findIndex((m) => m.id === id);
    const question = this.messages
      .slice(0, index)
      .reverse()
      .find((m) => m.role === "user");
    if (question) await this.send(question.content);
  }
  uploadDocument(file: File, signal?: AbortSignal): Promise<Attachment> {
    const generation = this.fileGeneration;
    const queued = this.fileQueue
      .catch(() => {})
      .then(async () => {
        if (generation !== this.fileGeneration)
          throw new DOMException("Stopped", "AbortError");
        if (
          !this.options.documents ||
          file.size > 10 * 1024 * 1024 ||
          !/\.(pdf|png|jpe?g|webp|gif|txt|md|csv|json|docx|xlsx|pptx)$/i.test(
            file.name,
          )
        )
          throw new Error("Attach a supported file up to 10 MB.");
        this.requireIdle();
        if (!this.active) this.active = await this.history.create();
        const id = this.active!.id;
        const abort = new AbortController();
        this.fileAbort = abort;
        this.drawer.setBusy(true);
        this.publish();
        try {
          const body = new FormData();
          body.append("file", file);
          const document = await this.transport.json<Attachment>(
            `${this.options.historyEndpoint ?? this.options.endpoint.replace(/\/chat\/?$/, "/conversations")}/${encodeURIComponent(id)}/documents`,
            {
              method: "POST",
              body,
              signal: AbortSignal.any([
                abort.signal,
                signal ?? this.lifetime.signal,
              ]),
            },
          );
          if (id === this.active?.id) {
            this.pendingAttachments.push(document);
            await this.loadDocuments();
          }
          return document;
        } finally {
          this.fileAbort = undefined;
          this.drawer.setBusy(!!this.turn);
          this.publish();
        }
      });
    this.fileQueue = queued;
    return queued;
  }
  widgetActions(
    confirm: (message: string) => Promise<boolean> = async (message) =>
      window.confirm(message),
  ): ChatActions {
    return {
      refreshUsage: () => this.refreshUsage(),
      send: async (payload) => {
        if (
          payload.conversationId !== "__draft__" &&
          payload.conversationId !== this.active?.id
        )
          await this.select(payload.conversationId);
        try {
          await this.send(
            payload.content || "Summarize the attached PDF and cite its pages.",
          );
        } catch (error) {
          this.viewError =
            error instanceof Error
              ? error.message
              : "Unable to complete the response";
          this.publish();
          throw error;
        }
      },
      stop: () => this.stop(),
      createConversation: () => this.createConversation(),
      selectConversation: (id) => this.select(id),
      renameConversation: async (id, title) => {
        await this.history.patch(id, { title });
        await this.refresh("");
      },
      deleteConversation: async (id) => {
        this.requireIdle();
        if (
          !(await confirm("Delete this conversation? This cannot be undone."))
        )
          return;
        await this.history.delete(id);
        if (this.active?.id === id) {
          this.active = undefined;
          this.messages = [];
        }
        await this.refresh("");
        if (!this.active) await this.createConversation();
      },
      loadEarlierMessages: async (id, cursor) => {
        const page = await this.history.messages(id, cursor);
        if (this.active?.id === id) {
          this.messages.unshift(...page.items);
          this.messageCursor = page.cursor;
        }
        return {
          items: page.items.map((m) => ({
            ...m,
            conversationId: id,
            attachments: m.attachments ?? [],
            status:
              m.status === "interrupted" ? ("cancelled" as const) : m.status,
          })),
          cursor: page.cursor,
        };
      },
      upload: async (file, signal, progress) => {
        const d = await this.uploadDocument(file, signal);
        progress(100);
        return { id: d.id };
      },
    };
  }
  open() {
    this.drawer.open();
  }
  close() {
    this.drawer.close();
  }
  setVisible(visible: boolean) {
    if (!visible) this.close();
    this.drawer.element.hidden = !visible;
  }
  toggle() {
    this.drawer.toggle();
  }
  destroy() {
    this.stop();
    this.disposed = true;
    this.lifetime.abort();
    this.drawer.destroy();
    this.observers.clear();
    if (this.history instanceof IndexedDBHistory) {
      const history = this.history;
      const messages = this.messages.map((m) => ({
        ...m,
        status: m.status === "streaming" ? ("interrupted" as const) : m.status,
      }));
      const save = this.active
        ? history.save(this.active.id, messages)
        : Promise.resolve();
      void save.catch(() => {}).finally(() => history.close());
    }
  }
}
export const ChatUISDK = {
  init(options: AssistantOptions) {
    return new AssistantController(options);
  },
};
export * from "./types";
export * from "./protocol";
export { ActionExecutor } from "./ActionExecutor";
export { PageInspector } from "./snapshot";
