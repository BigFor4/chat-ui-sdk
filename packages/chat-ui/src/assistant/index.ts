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
export class AssistantController {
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
    this.drawer.onStop = () => this.stop();
    this.drawer.onNew = () =>
      this.task(async () => {
        this.requireIdle();
        this.active = await this.history.create();
        this.messages = [];
        this.messageCursor = undefined;
        this.render();
        await this.refresh();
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
        this.emit({ type: "error", message: this.drawer.status.textContent });
      }
    });
  }
  private render() {
    if (!this.disposed) {
      this.drawer.renderMessages(this.messages, !!this.messageCursor);
      this.drawer.renderHistory(this.conversations, this.active?.id);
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
    const page = await this.history.messages(id);
    if (version !== this.selectionVersion || this.disposed) return;
    this.active = this.conversations.find((c) => c.id === id);
    this.messages = page.items;
    this.messageCursor = page.cursor;
    this.render();
    this.drawer.scrollToEnd();
  }
  private sending?: Promise<void>;
  private async send(text: string) {
    if (this.sending || this.disposed) return;
    this.sending = this.run(text);
    try {
      await this.sending;
    } finally {
      this.sending = undefined;
    }
  }
  private async run(text: string) {
    const controller = new AbortController();
    this.turn = controller;
    this.drawer.setBusy(true);
    this.drawer.status.textContent = "";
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
      this.messages.push({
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
    if (this.turn || this.sending)
      throw new Error(
        "A response is still running. Press Stop before switching or deleting this chat.",
      );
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
