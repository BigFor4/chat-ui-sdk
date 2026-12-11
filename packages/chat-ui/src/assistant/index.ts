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
import type { AssistantStreamEvent } from "./protocol";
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
  /** Set while this tab follows a run it did not start (another tab, or before a reload). */
  private attached?: AbortController;
  private runId?: string;
  private progress?: string;
  private liveMessage?: AssistantMessage;
  private publishTimer?: ReturnType<typeof setTimeout>;
  private lastPublish = 0;
  private active?: AssistantConversation;
  private conversations: AssistantConversation[] = [];
  private messages: AssistantMessage[] = [];
  private messageCursor?: string;
  private query = "";
  private historyCache?: AssistantConversation[];
  private historyCachedAt = 0;
  private historyRequests = new Map<string, Promise<AssistantConversation[]>>();
  private effort: import("../types").ModelEffort = "low";
  private historyVersion = 0;
  private selectionVersion = 0;
  private disposed = false;
  private preparation?: Promise<void>;
  private historyLoading = false;
  private historyError?: string;
  private uploadingFile?: string;
  private documentsVersion = 0;
  private removingFiles = new Set<string>();
  constructor(readonly options: AssistantOptions) {
    this.inspector = new PageInspector(options.agent);
    this.transport = new AssistantTransport(options);
    this.history =
      options.storage === "local"
        ? new IndexedDBHistory(options)
        : new ServerHistory(this.transport, this.lifetime.signal);
    this.drawer = new AssistantDrawer(options);
    try {
      const saved = localStorage.getItem(
        `chat-ui-sdk:effort:${options.userId ?? "default"}`,
      );
      if (saved === "low" || saved === "medium" || saved === "high")
        this.effort = saved;
    } catch {
      /* Preferences are optional. */
    }
    this.drawer.effort.setValue(this.effort);
    this.drawer.onEffort = (value) => this.setEffort(value);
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
          this.detach();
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
        this.detach();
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
      if (error instanceof DOMException && error.name === "AbortError") return;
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
  private async refresh(query = this.query, reuse = false) {
    this.query = query;
    // Mutations may refresh a filtered list; the unfiltered cache then needs revalidation.
    if (!reuse && query) this.historyCachedAt = 0;
    const version = ++this.historyVersion;
    let request = reuse ? this.historyRequests.get(query) : undefined;
    if (!request) {
      request = this.history.list(query);
      this.historyRequests.set(query, request);
    }
    let items: AssistantConversation[];
    try {
      items = await request;
    } finally {
      if (this.historyRequests.get(query) === request)
        this.historyRequests.delete(query);
    }
    if (this.disposed || version !== this.historyVersion) return;
    this.conversations = items;
    if (!query) {
      this.historyCache = items;
      this.historyCachedAt = Date.now();
    }
    this.drawer.renderHistory(this.conversations, this.active?.id);
    this.publish();
  }
  private async searchHistory(query: string) {
    this.query = query;
    if (!query && this.historyCache) {
      ++this.historyVersion;
      this.conversations = this.historyCache;
      this.drawer.renderHistory(this.conversations, this.active?.id);
      this.publish();
      if (Date.now() - this.historyCachedAt < 30_000) return;
    }
    await this.refresh(query, true);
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
    this.detach();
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
    // An answer still running (sent from another tab, or before a reload) is followed live.
    if (page.activeRun) this.attach(page.activeRun);
    await this.loadDocuments();
  }
  /** Follows a run this tab did not start. It never runs page actions and leaves when the user switches chats. */
  private attach(run: { id: string; messageId?: string }) {
    const message = this.messages.find(
      (m) => m.id === run.messageId && m.role === "assistant",
    );
    if (!message || this.turn) return;
    const controller = new AbortController(),
      conversationId = this.active?.id;
    this.attached = controller;
    this.runId = run.id;
    message.status = "streaming";
    this.drawer.setBusy(true);
    this.render();
    this.task(async () => {
      try {
        await this.transport.follow(run.id, 0, controller.signal, (event) =>
          this.apply(message, event, {
            signal: controller.signal,
            owner: false,
            resumed: true,
            steps: 0,
          }),
        );
      } catch (error) {
        if (message.status === "streaming") message.status = "interrupted";
        if (controller.signal.aborted) return;
        if ((error as { runGone?: boolean }).runGone)
          return this.reload(conversationId);
        throw error;
      } finally {
        if (this.attached === controller) {
          this.attached = undefined;
          this.runId = undefined;
          if (!this.disposed) {
            this.setProgress(undefined);
            this.drawer.setBusy(!!this.turn || !!this.fileAbort);
            this.render();
            this.task(() => this.refresh());
          }
        }
      }
    });
  }
  private detach() {
    if (!this.attached) return;
    this.attached.abort(new DOMException("Detached", "AbortError"));
    this.attached = undefined;
    this.runId = undefined;
    this.progress = undefined;
    this.drawer.status.textContent = "";
    this.drawer.setBusy(!!this.turn || !!this.fileAbort);
  }
  /** Shows the saved state of a conversation whose run is no longer streaming. */
  private async reload(id = this.active?.id) {
    if (!id || id !== this.active?.id) return;
    const page = await this.history.messages(id);
    if (id !== this.active?.id || this.disposed || this.turn) return;
    this.messages = page.items;
    this.messageCursor = page.cursor;
    this.render();
  }
  /** Applies one run event to the streaming message; shared by the sending tab and tabs that follow the run. */
  private async apply(
    assistant: AssistantMessage,
    event: AssistantStreamEvent,
    live: {
      signal: AbortSignal;
      owner: boolean;
      resumed: boolean;
      steps: number;
    },
  ) {
    this.emit(event);
    switch (event.type) {
      case "message_start":
        this.runId = event.runId;
        // A follower replays the run from its first event, so it rebuilds the text it already showed.
        if (!live.owner) {
          assistant.content = "";
          assistant.actions = [];
          this.renderLive(assistant);
        }
        break;
      case "text_delta":
        assistant.content += event.text;
        if (this.progress) this.setProgress(undefined);
        this.renderLive(assistant);
        break;
      case "activity":
        if (event.phase === "start") this.setProgress("Reading: " + event.name);
        else {
          (assistant.actions ??= []).push(
            event.name + (event.ok === false ? ": unavailable" : ": completed"),
          );
          if (!event.phase) this.setProgress("Reading: " + event.name);
          this.renderLive(assistant);
        }
        break;
      case "progress":
      case "status":
        this.setProgress(event.text);
        break;
      case "conversation_title":
        for (const conversation of this.conversations)
          if (conversation.id === event.conversationId)
            conversation.title = event.title;
        if (this.active?.id === event.conversationId)
          this.active.title = event.title;
        this.drawer.renderHistory(this.conversations, this.active?.id);
        this.publishSoon();
        break;
      case "usage":
        this.updateUsage(event.usage);
        if (event.usage.alert)
          this.emit({ type: "budget_alert", percent: event.usage.alert });
        break;
      case "message_end":
        assistant.status = event.status;
        break;
      case "tool_request": {
        // Page actions run only in the tab that sent the message, on its original stream.
        if (!live.owner || live.resumed) return;
        if (++live.steps > (this.options.agent?.maxSteps ?? 25))
          throw new Error("AI reached the maximum number of tool steps");
        let result: unknown;
        try {
          result = await this.executor.execute(event.tool, live.signal);
        } catch (error) {
          live.signal.throwIfAborted();
          result = {
            error: error instanceof Error ? error.message : "Tool failed",
            snapshot: this.inspector.snapshot(),
          };
        }
        live.signal.throwIfAborted();
        await this.transport.json(
          this.transport.runsPath(event.runId, "tool-results"),
          {
            method: "POST",
            body: JSON.stringify({ toolUseId: event.tool.id, result }),
            signal: live.signal,
          },
        );
        break;
      }
    }
  }
  private setProgress(text?: string) {
    this.progress = text;
    this.drawer.status.textContent = text ?? "";
    this.publishSoon();
  }
  /** Draws the streaming message at most once per frame, replacing only its own node. */
  private renderLive(message: AssistantMessage) {
    const scheduled = !!this.liveMessage;
    this.liveMessage = message;
    if (scheduled) return;
    const draw = () => {
      const live = this.liveMessage;
      this.liveMessage = undefined;
      if (this.disposed || !live) return;
      if (!this.drawer.updateMessage(live))
        this.drawer.renderMessages(this.messages, !!this.messageCursor);
      this.publishSoon();
    };
    if (typeof requestAnimationFrame === "function" && !document.hidden)
      requestAnimationFrame(draw);
    else setTimeout(draw, 50);
  }
  /** Host observers get the streaming state about ten times a second, not once per token. */
  private publishSoon() {
    if (this.publishTimer || this.disposed) return;
    this.publishTimer = setTimeout(
      () => {
        this.publishTimer = undefined;
        this.publish();
      },
      Math.max(0, 100 - (Date.now() - this.lastPublish)),
    );
  }
  private sending?: Promise<void>;
  private async send(text: string) {
    if (this.sending || this.disposed) return;
    if (this.attached)
      throw new Error(
        "This chat is still answering. Wait for it to finish or press Stop.",
      );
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
    let assistant: AssistantMessage | undefined,
      reloadAfter = false;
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
      const live = {
        signal: controller.signal,
        owner: true,
        resumed: false,
        steps: 0,
      };
      await this.transport.stream(
        {
          requestId,
          effort: this.effort,
          attachmentIds: attachments.map((file) => file.id),
          conversationId: conversation.id,
          content: text,
          snapshot: this.inspector.snapshot(),
          originUrl: this.options.getOriginUrl?.(),
          agentEnabled: this.options.agent?.enabled === true,
          maxSteps: this.options.agent?.maxSteps ?? 25,
          ...(this.options.storage === "local"
            ? { storage: "local", history: prior }
            : {}),
        },
        controller.signal,
        (event, resumed) => {
          // The step counter lives on `live`, so it is shared across reconnects.
          live.resumed = resumed;
          return this.apply(assistant!, event, live);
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
      // The run ended while this tab was reconnecting; the saved message is the real answer.
      if ((error as { runGone?: boolean }).runGone) reloadAfter = true;
      else if (!controller.signal.aborted) throw error;
    } finally {
      if (assistant && assistant.status === "streaming")
        assistant.status = "interrupted";
      this.progress = undefined;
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
        if (reloadAfter) this.task(() => this.reload());
      }
      if (saveError && !this.disposed) {
        this.drawer.status.textContent =
          "Could not save history on this device.";
        this.emit({ type: "error", message: this.drawer.status.textContent });
      }
    }
  }
  /** Stops the answer on the server too, whichever tab started it. */
  stop() {
    const runId = this.runId;
    this.fileGeneration++;
    this.fileAbort?.abort(new DOMException("Stopped by user", "AbortError"));
    this.turn?.abort(new DOMException("Stopped by user", "AbortError"));
    this.attached?.abort(new DOMException("Stopped by user", "AbortError"));
    if (runId)
      void this.transport
        .json(this.transport.runsPath(runId, "stop"), {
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
      effort: this.options.agent?.readOnly ? this.effort : undefined,
      usage: this.usage,
      files: this.documentItems,
      messageCursor: this.messageCursor,
      generating: !!this.turn || !!this.fileAbort || !!this.attached,
      progress: this.turn || this.attached ? this.progress : undefined,
      error: this.viewError,
      historyLoading: this.historyLoading,
      historyError: this.historyError,
    };
  }
  private publish() {
    clearTimeout(this.publishTimer);
    this.publishTimer = undefined;
    if (this.disposed) return;
    this.lastPublish = Date.now();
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
  /** Warm only the metadata index; never downloads conversation messages or files. */
  preloadHistory(): Promise<void> {
    if (this.historyCache && Date.now() - this.historyCachedAt < 30_000)
      return Promise.resolve();
    return this.refresh("", true);
  }

  prepareFullPage(force = false): Promise<void> {
    // Documents and quota must not delay the history list or the usable chat shell.
    this.task(() => this.loadDocuments());
    if (this.options.agent?.readOnly) this.task(() => this.refreshUsage());
    if (this.preparation) return this.preparation;
    this.historyError = undefined;
    if (this.historyCache) {
      this.query = "";
      this.conversations = this.historyCache;
      this.drawer.renderHistory(this.conversations, this.active?.id);
      this.publish();
      if (!force && Date.now() - this.historyCachedAt < 30_000)
        return Promise.resolve();
    }
    this.historyLoading = !this.historyCache;
    this.publish();
    this.preparation = (async () => {
      try {
        await this.refresh("", true);
      } catch (error) {
        if (!this.disposed)
          this.historyError =
            "Unable to load your conversations. Please try again.";
        throw error;
      } finally {
        this.historyLoading = false;
        this.preparation = undefined;
        this.publish();
      }
    })();
    return this.preparation;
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
    this.detach();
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
      const row = document.createElement("span");
      row.className = "chat-file-row";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "chat-file-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${file.name}`);
      remove.title = `Remove ${file.name}`;
      remove.onclick = () => this.task(() => this.removeFile(file.id));
      row.append(button, remove);
      this.drawer.documentList.append(row);
    }
    if (this.uploadingFile) {
      const row = document.createElement("span");
      row.className = "chat-file-row";
      row.append(document.createTextNode(`Uploading ${this.uploadingFile}…`));
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "chat-file-remove";
      cancel.textContent = "×";
      cancel.setAttribute("aria-label", `Cancel upload ${this.uploadingFile}`);
      cancel.onclick = () => this.stop();
      row.append(cancel);
      this.drawer.documentList.append(row);
    }
  }
  private async removeFile(documentId: string) {
    if (this.removingFiles.has(documentId)) return;
    this.requireIdle();
    if (this.attached)
      throw new Error(
        "Wait for the response to finish before removing a file.",
      );
    const id = this.active?.id;
    if (!id || !this.documentItems.some((file) => file.id === documentId))
      return;
    this.removingFiles.add(documentId);
    try {
      try {
        await this.transport.json(
          `${this.options.historyEndpoint ?? this.options.endpoint.replace(/\/chat\/?$/, "/conversations")}/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`,
          { method: "DELETE", signal: this.lifetime.signal },
        );
      } catch (error) {
        if ((error as { status?: number }).status !== 404) throw error;
      }
      if (this.active?.id !== id || this.disposed) return;
      this.documentsVersion++;
      this.documentItems = this.documentItems.filter(
        (file) => file.id !== documentId,
      );
      this.pendingAttachments = this.pendingAttachments.filter(
        (file) => file.id !== documentId,
      );
      this.viewError = undefined;
      this.messages = this.messages.map((message) => ({
        ...message,
        attachments: message.attachments?.filter(
          (file) => file.id !== documentId,
        ),
      }));
      this.render();
      this.showDocuments();
    } finally {
      this.removingFiles.delete(documentId);
    }
  }
  private async loadDocuments() {
    if (!this.options.documents || !this.active) return;
    const id = this.active.id;
    const version = this.documentsVersion;
    const page = await this.transport.json<{
      items: (Attachment & { pages: number })[];
    }>(
      `${this.options.historyEndpoint ?? this.options.endpoint.replace(/\/chat\/?$/, "/conversations")}/${encodeURIComponent(id)}/documents`,
    );
    if (this.active?.id !== id || version !== this.documentsVersion) return;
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
        signal?.throwIfAborted();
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
        this.uploadingFile = file.name;
        this.showDocuments();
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
          this.uploadingFile = undefined;
          this.showDocuments();
          this.drawer.setBusy(!!this.turn);
          this.publish();
        }
      });
    this.fileQueue = queued;
    return queued;
  }
  setEffort(value: import("../types").ModelEffort) {
    if (!["low", "medium", "high"].includes(value))
      throw new Error("Invalid model effort");
    this.effort = value;
    this.drawer.effort.setValue(value);
    try {
      localStorage.setItem(
        `chat-ui-sdk:effort:${this.options.userId ?? "default"}`,
        value,
      );
    } catch {
      /* Optional preference. */
    }
    this.publish();
  }
  widgetActions(
    confirm: (message: string) => Promise<boolean> = async (message) =>
      window.confirm(message),
  ): ChatActions {
    return {
      setEffort: (value) => this.setEffort(value),
      refreshHistory: () => this.prepareFullPage(true),
      removeFile: (id) => this.removeFile(id),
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
          this.detach();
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
  /** Leaves the page: the answer keeps running on the server and is shown again on the next visit. */
  destroy() {
    this.fileGeneration++;
    this.fileAbort?.abort(new DOMException("Closed", "AbortError"));
    this.turn?.abort(new DOMException("Closed", "AbortError"));
    this.detach();
    this.disposed = true;
    clearTimeout(this.publishTimer);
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
