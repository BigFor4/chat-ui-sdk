import type {
  Attachment,
  ChatActions,
  ChatConfig,
  ChatData,
  ChatEvent,
  ChatMessage,
  SendMessagePayload,
} from "../types";
import { EventEmitter, id, errorText } from "./EventEmitter";
import { MessageManager } from "./MessageManager";
import { HistoryManager } from "./HistoryManager";
import { UploadManager } from "./UploadManager";
import { summarizeConversationTitle } from "./conversationTitle";
import { assertDataOnly } from "./dataOnly";

/** Network-free UI state. The host owns data, persistence and every service call. */
export class ChatEngine {
  readonly messages = new MessageManager();
  readonly history: HistoryManager;
  readonly uploads: UploadManager;
  readonly changes = new EventEmitter<void>();
  readonly events = new EventEmitter<ChatEvent>();
  readonly config: ChatConfig;
  activeId = "";
  error?: string;
  loading = false;
  selectingId?: string;
  creating = false;
  private emptyIds = new Set<string>();
  private nonEmptyIds = new Set<string>();
  private loadedIds = new Set<string>();
  messageCursor?: string;
  private runs = new Map<
    string,
    { controller: AbortController; payload: SendMessagePayload }
  >();
  private titleControllers = new Map<string, AbortController>();
  private cancelled = new Set<string>();
  private loadVersion = 0;
  private version = 0;
  private disposed = false;
  constructor(config: ChatConfig = {}) {
    assertDataOnly(config);
    this.config = {
      optimistic: config.optimistic,
      conversationTitle: config.conversationTitle,
      maxFileSize: config.maxFileSize,
      allowedMimeTypes: config.allowedMimeTypes,
      actions: { ...config.actions },
      data: { ...config.data },
    };
    this.history = new HistoryManager({
      list: async (cursor) =>
        cursor && this.config.actions?.loadMoreConversations
          ? this.config.actions.loadMoreConversations(cursor)
          : { items: [...this.history.items], cursor: this.history.cursor },
      load: async (cid, cursor) =>
        cursor && this.config.actions?.loadEarlierMessages
          ? this.config.actions.loadEarlierMessages(cid, cursor)
          : { items: this.messages.list(cid), cursor: this.messageCursor },
      create: async (title) => {
        if (!this.config.actions?.createConversation)
          throw new Error("Conversation creation is handled by the host");
        return this.config.actions.createConversation(title);
      },
      rename: async (cid, title) => {
        if (this.config.actions?.renameConversation)
          await this.config.actions.renameConversation(cid, title);
        else throw new Error("Conversation renaming is handled by the host");
      },
      delete: async (cid) => {
        if (this.config.actions?.deleteConversation)
          await this.config.actions.deleteConversation(cid);
        else throw new Error("Conversation deletion is handled by the host");
      },
    });
    this.history.controlled = !config.optimistic;
    this.uploads = new UploadManager(
      config.actions?.upload,
      config.maxFileSize,
      config.allowedMimeTypes,
    );
    this.updateData(config.data ?? {});
  }
  notify = (): void => {
    if (!this.disposed) this.changes.emit();
  };
  get draft() {
    return this.history.draft(this.activeId);
  }
  get busy(): boolean {
    return (
      this.runs.has(this.activeId) ||
      !!this.config.data?.generating ||
      this.messages
        .list(this.activeId)
        .some(
          (m) =>
            m.role === "assistant" &&
            ["pending", "streaming"].includes(m.status),
        )
    );
  }
  async initialize(): Promise<void> {
    if (!this.activeId && this.history.items[0])
      this.activeId = this.history.items[0].id;
    if (
      !this.activeId &&
      this.config.optimistic &&
      this.config.actions?.createConversation
    )
      await this.create();
    this.notify();
  }
  /** Apply the host's current view data, including successive streaming snapshots. */
  updateData(patch: ChatData): void {
    if (this.disposed) return;
    assertDataOnly(patch);
    this.config.data = { ...this.config.data, ...patch };
    if (patch.conversations !== undefined) {
      this.history.items = patch.conversations.map((c) => ({ ...c }));
      if (
        this.activeId &&
        !this.history.items.some((c) => c.id === this.activeId) &&
        patch.activeConversationId === undefined
      )
        this.activeId = this.history.items[0]?.id ?? "";
    }
    if (patch.activeConversationId !== undefined) {
      this.activeId = patch.activeConversationId;
    }
    if (!this.activeId)
      this.activeId =
        patch.messages?.[0]?.conversationId ?? this.history.items[0]?.id ?? "";
    if (patch.messages !== undefined) {
      if (this.activeId) this.loadedIds.add(this.activeId);
      const grouped = new Map<string, ChatMessage[]>();
      for (const m of patch.messages) {
        this.nonEmptyIds.add(m.conversationId);
        const list = grouped.get(m.conversationId) ?? [];
        list.push({ ...m, attachments: [...m.attachments] });
        grouped.set(m.conversationId, list);
      }
      if (this.activeId && !grouped.has(this.activeId))
        this.messages.set(this.activeId, []);
      for (const [cid, list] of grouped) this.messages.set(cid, list);
    }
    if ("loading" in patch) this.loading = !!patch.loading;
    if ("error" in patch) this.error = patch.error;
    if ("messageCursor" in patch) this.messageCursor = patch.messageCursor;
    if ("historyCursor" in patch) this.history.cursor = patch.historyCursor;
    this.notify();
  }
  async updateConfig(patch: Partial<ChatConfig>): Promise<void> {
    assertDataOnly(patch);
    if (this.disposed) throw new Error("ChatEngine is disposed");
    if (patch.actions && patch.actions !== this.config.actions) {
      for (const cid of [...this.runs.keys()]) this.stop(cid);
      this.version++;
      this.loadVersion++;
      this.selectingId = undefined;
      this.titleControllers.forEach((c) => c.abort());
      this.titleControllers.clear();
    }
    const { data, ...rest } = patch;
    Object.assign(this.config, rest);
    this.history.controlled = !this.config.optimistic;
    this.uploads.configure(
      this.config.actions?.upload,
      this.config.maxFileSize,
      this.config.allowedMimeTypes,
    );
    if (data) this.updateData(data);
    this.notify();
  }
  /** Receive data events from host callbacks. No socket or subscription is opened by the SDK. */
  receive(event: ChatEvent): void {
    if (this.disposed) return;
    if ("messageId" in event && this.cancelled.has(event.messageId)) return;
    if (event.type === "conversation.updated")
      this.history.items = [
        event.conversation,
        ...this.history.items.filter((c) => c.id !== event.conversation.id),
      ];
    this.messages.apply(event);
    this.events.emit(event);
    this.notify();
  }
  get emptyConversationId(): string | undefined {
    return this.history.items.find(
      (c) =>
        (this.emptyIds.has(c.id) ||
          (c.title === "New conversation" && this.loadedIds.has(c.id)) ||
          c.messageCount === 0) &&
        !this.nonEmptyIds.has(c.id) &&
        !this.messages.list(c.id).length &&
        !c.messageCount,
    )?.id;
  }
  async create(title = "New conversation"): Promise<void> {
    if (this.creating) return;
    const emptyId = this.emptyConversationId;
    if (emptyId) {
      if (emptyId !== this.activeId) await this.select(emptyId);
      return;
    }
    const version = this.version;
    this.creating = true;
    this.notify();
    try {
      const item = await this.history.create(title);
      if (this.disposed || version !== this.version) return;
      this.emptyIds.add(item.id);
      if (this.config.optimistic) await this.select(item.id);
    } finally {
      this.creating = false;
      this.notify();
    }
  }
  async select(cid: string): Promise<void> {
    const version = ++this.loadVersion;
    this.error = undefined;
    this.selectingId = cid;
    this.notify();
    try {
      const result = await this.config.actions?.selectConversation?.(cid);
      if (this.disposed || version !== this.loadVersion) return;
      if (Array.isArray(result)) {
        this.messages.set(cid, result);
        this.activeId = cid;
      } else if (
        this.config.optimistic ||
        !this.config.actions?.selectConversation
      )
        this.activeId = cid;
    } catch (e) {
      if (version === this.loadVersion) this.error = errorText(e);
    } finally {
      if (version === this.loadVersion) this.selectingId = undefined;
      this.notify();
    }
  }
  async moreMessages(): Promise<void> {
    if (!this.messageCursor || !this.config.actions?.loadEarlierMessages)
      return;
    const cid = this.activeId,
      version = this.loadVersion;
    const page = await this.config.actions.loadEarlierMessages(
      cid,
      this.messageCursor,
    );
    if (this.disposed || version !== this.loadVersion) return;
    this.messages.set(cid, [...page.items, ...this.messages.list(cid)]);
    this.messageCursor = page.cursor;
    this.notify();
  }
  async delete(cid: string): Promise<void> {
    const version = this.version;
    this.stop(cid);
    this.titleControllers.get(cid)?.abort();
    await this.history.delete(cid);
    if (this.disposed || version !== this.version) return;
    if (this.config.optimistic) {
      this.history
        .draft(cid)
        .attachments.forEach((a) => this.uploads.release(a));
      this.messages
        .list(cid)
        .forEach((m) => m.attachments.forEach((a) => this.uploads.release(a)));
      this.messages.removeConversation(cid);
      if (this.activeId === cid) {
        this.activeId = this.history.items[0]?.id ?? "";
        if (!this.activeId && this.config.actions?.createConversation)
          await this.create();
      }
    }
    this.notify();
  }
  async addFiles(files: File[]): Promise<void> {
    for (const file of files)
      try {
        this.draft.attachments.push(this.uploads.prepare(file));
      } catch (e) {
        this.error = errorText(e);
      }
    this.notify();
  }
  removeAttachment(aid: string): void {
    const attachment = this.draft.attachments.find((a) => a.id === aid);
    if (attachment) this.uploads.release(attachment);
    this.draft.attachments = this.draft.attachments.filter((a) => a.id !== aid);
    this.notify();
  }
  async uploadAttachment(aid: string): Promise<void> {
    const a = this.draft.attachments.find((a) => a.id === aid);
    if (a) await this.uploadAttachmentFor(a);
  }
  async send(): Promise<void> {
    const cid = this.activeId,
      send = this.config.actions?.send;
    if (!cid || this.busy || !send) return;
    const draft = this.draft;
    if (!draft.text.trim() && !draft.attachments.length) return;
    this.error = undefined;
    const selected = [...draft.attachments];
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
      if (this.config.actions?.upload)
        for (const a of selected) {
          if (controller.signal.aborted) return;
          await this.uploadAttachmentFor(a);
          if (a.status !== "uploaded")
            throw new Error(a.error || "Upload failed");
        }
      if (controller.signal.aborted) return;
      // Host receives File/Blob bytes directly; no endpoint or credential is involved.
      payload.attachments = [...selected];
      const user: ChatMessage = {
        id: payload.userMessageId,
        conversationId: cid,
        role: "user",
        content: payload.content,
        attachments: selected,
        status: "completed",
        createdAt: new Date().toISOString(),
      };
      const first = !this.messages.list(cid).some((m) => m.role === "user");
      if (this.config.optimistic) {
        this.nonEmptyIds.add(cid);
        this.messages.add(user);
        this.messages.add({
          ...user,
          id: payload.assistantMessageId,
          role: "assistant",
          content: "",
          attachments: [],
          status: "pending",
        });
      }
      if (draft.text === payload.content) draft.text = "";
      draft.attachments = draft.attachments.filter(
        (a) => !selected.includes(a),
      );
      this.notify();
      await this.run(payload, controller, send);
      if (!controller.signal.aborted) this.nonEmptyIds.add(cid);
      if (first && !controller.signal.aborted) void this.nameConversation(user);
    } catch (e) {
      if (!controller.signal.aborted) {
        this.error = errorText(e);
        if (this.config.optimistic)
          this.messages.update(cid, payload.assistantMessageId, {
            status: "failed",
            error: this.error,
          });
        if (!this.config.optimistic) {
          if (!draft.text) draft.text = payload.content;
          draft.attachments = [...new Set([...selected, ...draft.attachments])];
        }
      }
    } finally {
      if (this.runs.get(cid)?.controller === controller) this.runs.delete(cid);
      this.notify();
    }
  }
  private async run(
    payload: SendMessagePayload,
    controller: AbortController,
    action: NonNullable<ChatActions["send"]>,
  ): Promise<void> {
    const version = this.version;
    const result = await action(payload, {
      signal: controller.signal,
      emit: (event) => {
        if (!controller.signal.aborted && version === this.version)
          this.receive(event);
      },
    });
    if (controller.signal.aborted || version !== this.version || this.disposed)
      return;
    if (result)
      for (const message of Array.isArray(result) ? result : [result])
        this.messages.add(message);
    if (this.config.optimistic)
      this.messages.apply({
        type: "message.completed",
        conversationId: payload.conversationId,
        messageId: payload.assistantMessageId,
      });
  }
  async retry(messageId: string): Promise<void> {
    const action = this.config.actions?.retry ?? this.config.actions?.send;
    if (this.busy || !action) return;
    const cid = this.activeId,
      list = this.messages.list(cid),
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
      attachments: [...user.attachments],
    };
    const controller = new AbortController();
    this.cancelled.delete(messageId);
    this.runs.set(cid, { controller, payload });
    if (this.config.optimistic)
      this.messages.update(cid, messageId, {
        status: "pending",
        content: "",
        error: undefined,
      });
    this.notify();
    try {
      await this.run(payload, controller, action);
    } catch (e) {
      if (!controller.signal.aborted) {
        this.error = errorText(e);
        if (this.config.optimistic)
          this.messages.update(cid, messageId, {
            status: "failed",
            error: this.error,
          });
      }
    } finally {
      if (this.runs.get(cid)?.controller === controller) this.runs.delete(cid);
      this.notify();
    }
  }
  stop(cid = this.activeId): void {
    const run = this.runs.get(cid);
    run?.controller.abort();
    if (run) {
      this.cancelled.add(run.payload.assistantMessageId);
      this.messages.apply({
        type: "message.cancelled",
        conversationId: cid,
        messageId: run.payload.assistantMessageId,
      });
      this.runs.delete(cid);
    }
    for (const m of this.messages.list(cid))
      if (
        m.role === "assistant" &&
        ["pending", "streaming"].includes(m.status)
      ) {
        this.cancelled.add(m.id);
        this.messages.apply({
          type: "message.cancelled",
          conversationId: cid,
          messageId: m.id,
        });
      }
    this.history.draft(cid).attachments.forEach((a) => {
      if (a.status === "uploading") {
        this.uploads.cancel(a);
        a.status = "pending";
      }
    });
    try {
      void Promise.resolve(this.config.actions?.stop?.(cid)).catch((e) => {
        this.error = errorText(e);
        this.notify();
      });
    } catch (e) {
      this.error = errorText(e);
    }
    this.notify();
  }
  private async nameConversation(firstMessage: ChatMessage): Promise<void> {
    const cid = firstMessage.conversationId;
    const conversation = this.history.items.find((item) => item.id === cid);
    if (
      this.config.conversationTitle === false ||
      !this.config.actions?.renameConversation ||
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

  private async uploadAttachmentFor(attachment: Attachment): Promise<void> {
    await this.uploads.upload(attachment, this.notify);
    if (["uploaded", "failed"].includes(attachment.status))
      this.events.emit({
        type:
          attachment.status === "uploaded"
            ? "attachment.uploaded"
            : "attachment.failed",
        attachment,
      });
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.version++;
    this.loadVersion++;
    for (const run of this.runs.values()) run.controller.abort();
    this.runs.clear();
    this.titleControllers.forEach((c) => c.abort());
    this.titleControllers.clear();
    for (const conversation of this.history.items) {
      this.history
        .draft(conversation.id)
        .attachments.forEach((a) => this.uploads.release(a));
      this.messages
        .list(conversation.id)
        .forEach((m) => m.attachments.forEach((a) => this.uploads.release(a)));
    }
    this.uploads.dispose();
    this.changes.clear();
    this.events.clear();
  }
}
