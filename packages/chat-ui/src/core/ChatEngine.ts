import type { BackendConnectionConfig, ChatTransport } from "../types";
import { createBackendConfig } from "../transport/createBackendConfig";
import type {
  ChatConfig,
  ChatEvent,
  ChatMessage,
  SendMessagePayload,
} from "../types";
import { EventEmitter, id, errorText } from "./EventEmitter";
import { MessageManager } from "./MessageManager";
import { HistoryManager } from "./HistoryManager";
import { UploadManager } from "./UploadManager";
import { summarizeConversationTitle } from "./conversationTitle";
export class ChatEngine {
  private titleControllers = new Map<string, AbortController>();
  readonly messages = new MessageManager();
  readonly history: HistoryManager;
  readonly uploads: UploadManager;
  readonly changes = new EventEmitter<void>();
  readonly events = new EventEmitter<ChatEvent>();
  activeId = "";
  error?: string;
  loading = false;
  messageCursor?: string;
  connectionStatus: "connecting" | "connected" | "disconnected" =
    "disconnected";
  private runs = new Map<
    string,
    { controller: AbortController; payload: SendMessagePayload }
  >();
  private loadVersion = 0;
  private unsubscribe: () => void;
  private disposed = false;
  private configVersion = 0;
  private started = false;
  readonly config: ChatConfig;
  constructor(config: ChatConfig) {
    this.config = { ...config };
    this.history = new HistoryManager(config.history);
    this.uploads = new UploadManager(
      config.upload,
      config.maxFileSize,
      config.allowedMimeTypes,
    );
    this.unsubscribe = this.bindTransport(config.transport);
  }
  private bindTransport(transport: ChatTransport): () => void {
    return transport.subscribe((event) => {
      if (this.disposed || transport !== this.config.transport) return;
      if ("messageId" in event) {
        const run = this.runs.get(event.conversationId);
        if (
          !run ||
          run.payload.assistantMessageId !== event.messageId ||
          run.controller.signal.aborted
        )
          return;
      }
      if (
        event.type === "message.created" &&
        !this.runs.has(event.message.conversationId)
      )
        return;
      if (event.type === "connection.status")
        this.connectionStatus = event.status;
      if (event.type === "conversation.updated")
        this.history.items = [
          event.conversation,
          ...this.history.items.filter((c) => c.id !== event.conversation.id),
        ];
      this.messages.apply(event);
      this.events.emit(event);
      this.notify();
    });
  }
  /** Replaces connection dependencies in place; drafts remain owned by this engine. */
  async updateConfig(patch: Partial<ChatConfig>): Promise<void> {
    if (this.disposed) throw new Error("ChatEngine is disposed");
    const reloadHistory =
      patch.history !== undefined && (!!this.activeId || this.started);
    const version = ++this.configVersion;
    const replacingTransport =
      patch.transport !== undefined &&
      patch.transport !== this.config.transport;
    const replacingHistory =
      patch.history !== undefined && patch.history !== this.config.history;
    if (replacingTransport || replacingHistory) {
      for (const cid of [...this.runs.keys()]) this.stop(cid);
      this.titleControllers.forEach((controller) => controller.abort());
      this.titleControllers.clear();
      this.loadVersion++;
      this.loading = false;
    }
    if (replacingTransport) {
      this.unsubscribe();
      this.config.transport.disconnect();
    }
    Object.assign(this.config, patch);
    if (replacingHistory) this.history.setProvider(this.config.history);
    if (patch.upload !== undefined)
      for (const conversation of this.history.items)
        for (const attachment of this.history.draft(conversation.id)
          .attachments) {
          if (attachment.file && attachment.status === "uploaded") {
            attachment.status = "pending";
            attachment.progress = 0;
          }
        }
    this.uploads.configure(
      this.config.upload,
      this.config.maxFileSize,
      this.config.allowedMimeTypes,
    );
    if (replacingTransport) {
      this.unsubscribe = this.bindTransport(this.config.transport);
      this.connectionStatus = "connecting";
    }
    this.error = undefined;
    this.notify();
    try {
      if (replacingTransport) await this.config.transport.connect();
      if (version !== this.configVersion || this.disposed) return;
      if (replacingTransport) this.connectionStatus = "connected";
      if (replacingHistory && reloadHistory) {
        const active = this.activeId;
        await this.history.list();
        if (version !== this.configVersion || this.disposed) return;
        if (this.history.items.some((item) => item.id === active))
          await this.select(active);
        else if (this.history.items[0])
          await this.select(this.history.items[0].id);
        else await this.create();
      }
    } catch (error) {
      if (version !== this.configVersion || this.disposed) return;
      this.error = errorText(error);
      throw error;
    } finally {
      if (version === this.configVersion) this.notify();
    }
  }
  /** Applies API/auth/endpoints/HTTP/SSE/WebSocket bridge URLs without reloading the page. */
  async updateBackend(config: BackendConnectionConfig): Promise<void> {
    await this.updateConfig(createBackendConfig(config));
  }
  notify = (): void => {
    if (!this.disposed) this.changes.emit();
  };
  get draft() {
    return this.history.draft(this.activeId);
  }
  get busy(): boolean {
    return this.runs.has(this.activeId);
  }
  async initialize(): Promise<void> {
    const version = this.configVersion;
    this.started = true;
    try {
      await this.config.transport.connect();
      if (this.disposed || version !== this.configVersion) return;
      this.connectionStatus = "connected";
      await this.history.list();
      if (this.disposed || version !== this.configVersion) return;
      if (this.history.items[0]) await this.select(this.history.items[0].id);
      else await this.create();
    } catch (e) {
      this.error = errorText(e);
    }
    this.notify();
  }
  async create(): Promise<void> {
    const version = this.configVersion;
    const item = await this.history.create();
    if (this.disposed || version !== this.configVersion) return;
    await this.select(item.id);
  }
  async select(conversationId: string): Promise<void> {
    this.activeId = conversationId;
    this.error = undefined;
    const version = ++this.loadVersion;
    this.loading = true;
    this.notify();
    try {
      const page = await this.config.history.load(conversationId);
      if (version !== this.loadVersion) return;
      if (!this.runs.has(conversationId))
        this.messages.set(conversationId, page.items);
      this.messageCursor = page.cursor;
    } catch (e) {
      if (version === this.loadVersion) this.error = errorText(e);
    } finally {
      if (version === this.loadVersion) this.loading = false;
      this.notify();
    }
  }
  async moreMessages(): Promise<void> {
    if (!this.messageCursor) return;
    const cid = this.activeId,
      version = this.loadVersion;
    const page = await this.config.history.load(cid, this.messageCursor);
    if (version !== this.loadVersion) return;
    this.messages.set(cid, [...page.items, ...this.messages.list(cid)]);
    this.messageCursor = page.cursor;
    this.notify();
  }
  async delete(conversationId: string): Promise<void> {
    const version = this.configVersion;
    this.titleControllers.get(conversationId)?.abort();
    this.stop(conversationId);
    const draft = this.history.draft(conversationId);
    draft.attachments.forEach((a) => this.uploads.release(a));
    this.messages
      .list(conversationId)
      .forEach((m) => m.attachments.forEach((a) => this.uploads.release(a)));
    await this.history.delete(conversationId);
    if (this.disposed || version !== this.configVersion) return;
    this.messages.removeConversation(conversationId);
    if (this.activeId === conversationId) {
      if (this.history.items[0]) await this.select(this.history.items[0].id);
      else await this.create();
    }
    this.notify();
  }
  async addFiles(files: File[]): Promise<void> {
    const cid = this.activeId;
    const draft = this.history.draft(cid);
    for (const file of files) {
      try {
        const attachment = this.uploads.prepare(file);
        draft.attachments.push(attachment);
      } catch (e) {
        this.error = errorText(e);
      }
    }
    this.notify();
  }
  removeAttachment(attachmentId: string): void {
    const attachment = this.draft.attachments.find(
      (a) => a.id === attachmentId,
    );
    if (attachment) this.uploads.release(attachment);
    this.draft.attachments = this.draft.attachments.filter(
      (a) => a.id !== attachmentId,
    );
    this.notify();
  }
  async uploadAttachment(attachmentId: string): Promise<void> {
    const attachment = this.draft.attachments.find(
      (a) => a.id === attachmentId,
    );
    if (!attachment) return;
    await this.uploads.upload(attachment, this.notify);
    this.events.emit({
      type:
        attachment.status === "uploaded"
          ? "attachment.uploaded"
          : "attachment.failed",
      attachment,
    });
  }
  async send(): Promise<void> {
    const cid = this.activeId;
    if (!cid || this.runs.has(cid)) return;
    const draft = this.history.draft(cid);
    if (!draft.text.trim() && !draft.attachments.length) return;
    this.error = undefined;
    const selectedAttachments = [...draft.attachments];
    const payload: SendMessagePayload = {
      requestId: id(),
      conversationId: cid,
      userMessageId: id(),
      assistantMessageId: id(),
      content: draft.text,
      attachments: [],
    };
    const controller = new AbortController();
    this.runs.set(cid, { controller, payload });
    this.notify();
    try {
      for (const attachment of selectedAttachments) {
        if (controller.signal.aborted) return;
        await this.uploadAttachmentFor(attachment);
        if (attachment.status !== "uploaded")
          throw new Error(attachment.error || "Upload failed");
      }
      if (controller.signal.aborted) return;
      payload.attachments = selectedAttachments.map(
        ({ id, name, size, type, url, status, progress }) => ({
          id,
          name,
          size,
          type,
          url,
          status,
          progress,
        }),
      );
      const now = new Date().toISOString();
      const user: ChatMessage = {
        id: payload.userMessageId,
        conversationId: cid,
        role: "user",
        content: payload.content,
        attachments: selectedAttachments,
        status: "completed",
        createdAt: now,
      };
      const firstUserMessage = !this.messages
        .list(cid)
        .some((message) => message.role === "user");
      this.messages.add(user);
      if (firstUserMessage) void this.nameConversation(user);
      this.messages.add({
        ...user,
        id: payload.assistantMessageId,
        role: "assistant",
        content: "",
        attachments: [],
        status: "pending",
      });
      if (draft.text === payload.content) draft.text = "";
      draft.attachments = draft.attachments.filter(
        (attachment) => !selectedAttachments.includes(attachment),
      );
      this.notify();
      await this.run(payload, controller);
    } catch (e) {
      if (!controller.signal.aborted) {
        this.error = errorText(e);
        this.messages.update(cid, payload.assistantMessageId, {
          status: "failed",
          error: this.error,
        });
      }
    } finally {
      if (this.runs.get(cid)?.controller === controller) this.runs.delete(cid);
      this.notify();
    }
  }
  private async nameConversation(firstMessage: ChatMessage): Promise<void> {
    const cid = firstMessage.conversationId;
    const conversation = this.history.items.find((item) => item.id === cid);
    if (
      this.config.conversationTitle === false ||
      !conversation ||
      conversation.title !== "New conversation" ||
      this.history.revision(cid) !== 0
    )
      return;
    const revision = this.history.revision(cid),
      controller = new AbortController();
    this.titleControllers.set(cid, controller);
    try {
      let title = summarizeConversationTitle(firstMessage);
      if (this.config.conversationTitle) {
        try {
          const generated = await this.config.conversationTitle({
            conversation: { ...conversation },
            firstMessage,
            signal: controller.signal,
          });
          const normalized = generated.replace(/\s+/g, " ").trim();
          if (normalized) title = Array.from(normalized).slice(0, 64).join("");
        } catch {
          /* A failed summarizer falls back to the local topic. */
        }
      }
      if (
        controller.signal.aborted ||
        this.disposed ||
        this.history.revision(cid) !== revision ||
        !this.history.items.some((item) => item.id === cid)
      )
        return;
      await this.history.rename(cid, title, revision);
      const updated = this.history.items.find((item) => item.id === cid);
      if (!controller.signal.aborted && updated)
        this.events.emit({
          type: "conversation.updated",
          conversation: updated,
        });
    } catch (error) {
      if (!controller.signal.aborted && !this.disposed)
        this.history.error = `Unable to save conversation title: ${errorText(error)}`;
    } finally {
      if (this.titleControllers.get(cid) === controller)
        this.titleControllers.delete(cid);
      this.notify();
    }
  }
  private async uploadAttachmentFor(
    attachment: import("../types").Attachment,
  ): Promise<void> {
    await this.uploads.upload(attachment, this.notify);
    this.events.emit({
      type:
        attachment.status === "uploaded"
          ? "attachment.uploaded"
          : "attachment.failed",
      attachment,
    });
  }
  private async run(
    payload: SendMessagePayload,
    controller: AbortController,
  ): Promise<void> {
    await this.config.transport.sendMessage(payload, controller.signal);
    if (!controller.signal.aborted)
      this.messages.apply({
        type: "message.completed",
        conversationId: payload.conversationId,
        messageId: payload.assistantMessageId,
      });
  }
  async retry(messageId: string): Promise<void> {
    const cid = this.activeId;
    if (this.busy) return;
    const list = this.messages.list(cid),
      index = list.findIndex((m) => m.id === messageId),
      assistant = list[index],
      user = list
        .slice(0, index)
        .reverse()
        .find((m) => m.role === "user");
    if (!user || !assistant) return;
    const payload: SendMessagePayload = {
      requestId: id(),
      conversationId: cid,
      userMessageId: user.id,
      assistantMessageId: assistant.id,
      content: user.content,
      attachments: user.attachments.map(
        ({ id, name, size, type, url, status, progress }) => ({
          id,
          name,
          size,
          type,
          url,
          status,
          progress,
        }),
      ),
    };
    const controller = new AbortController();
    this.runs.set(cid, { payload, controller });
    this.messages.update(cid, messageId, {
      status: "pending",
      content: "",
      error: undefined,
    });
    this.notify();
    try {
      await this.run(payload, controller);
    } catch (e) {
      if (!controller.signal.aborted)
        this.messages.update(cid, messageId, {
          status: "failed",
          error: errorText(e),
        });
    } finally {
      if (this.runs.get(cid)?.controller === controller) this.runs.delete(cid);
      this.notify();
    }
  }
  stop(cid = this.activeId): void {
    const run = this.runs.get(cid);
    if (!run) return;
    run.controller.abort();
    this.messages.apply({
      type: "message.cancelled",
      conversationId: cid,
      messageId: run.payload.assistantMessageId,
    });
    this.runs.delete(cid);
    this.history.draft(cid).attachments.forEach((a) => {
      if (a.status === "uploading") {
        this.uploads.cancel(a);
        a.status = "pending";
      }
    });
    void this.config.transport.stopMessage?.(cid).catch((e) => {
      this.error = errorText(e);
      this.notify();
    });
    this.notify();
  }
  dispose(): void {
    this.disposed = true;
    this.configVersion++;
    this.loadVersion++;
    this.titleControllers.forEach((controller) => controller.abort());
    this.titleControllers.clear();
    for (const cid of this.runs.keys()) this.stop(cid);
    this.unsubscribe();
    this.config.transport.disconnect();
    for (const conversation of this.history.items) {
      this.history
        .draft(conversation.id)
        .attachments.forEach((a) => this.uploads.release(a));
      this.messages
        .list(conversation.id)
        .forEach((m) => m.attachments.forEach((a) => this.uploads.release(a)));
    }
    this.changes.clear();
    this.events.clear();
  }
}
