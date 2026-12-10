import type {
  AssistantConversation,
  AssistantMessage,
  AssistantOptions,
} from "./types";
import { AssistantTransport } from "./transport";
export interface HistoryPage<T> {
  items: T[];
  cursor?: string;
  /** Set by the server while an answer in this conversation is still running (any tab). */
  activeRun?: { id: string; messageId?: string };
}
export interface AssistantHistory {
  list(query?: string): Promise<AssistantConversation[]>;
  create(): Promise<AssistantConversation>;
  messages(id: string, cursor?: string): Promise<HistoryPage<AssistantMessage>>;
  patch(
    id: string,
    patch: Partial<Pick<AssistantConversation, "title" | "pinned">>,
  ): Promise<void>;
  delete(id?: string): Promise<void>;
  save?(id: string, messages: AssistantMessage[]): Promise<void>;
}
export class ServerHistory implements AssistantHistory {
  readonly endpoint: string;
  constructor(
    private transport: AssistantTransport,
    private signal: AbortSignal,
  ) {
    this.endpoint =
      transport.options.historyEndpoint ??
      transport.options.endpoint.replace(/\/chat\/?$/, "/conversations");
  }
  async list(q = "") {
    const index = await this.transport.json<{
      isHistoryArray: AssistantConversation[];
    }>(`${this.endpoint}?${new URLSearchParams({ q })}`, {
      signal: this.signal,
    });
    return index.isHistoryArray;
  }
  create() {
    return this.transport.json<AssistantConversation>(this.endpoint, {
      method: "POST",
      body: "{}",
      signal: this.signal,
    });
  }
  messages(id: string, cursor = "") {
    return this.transport.json<HistoryPage<AssistantMessage>>(
      `${this.endpoint}/${encodeURIComponent(id)}/messages?${new URLSearchParams({ cursor })}`,
      { signal: this.signal },
    );
  }
  async patch(id: string, patch: object) {
    await this.transport.json(`${this.endpoint}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
      signal: this.signal,
    });
  }
  async delete(id?: string) {
    await this.transport.json(
      this.endpoint + (id ? "/" + encodeURIComponent(id) : ""),
      { method: "DELETE", signal: this.signal },
    );
  }
}
interface LocalConversation extends AssistantConversation {
  expiresAt: number;
}
interface LocalIndex {
  userId: string;
  isHistoryArray: LocalConversation[];
}
interface LocalMessages {
  id: string;
  items: AssistantMessage[];
}
export class IndexedDBHistory implements AssistantHistory {
  private database: Promise<IDBDatabase>;
  private userId: string;
  constructor(private options: AssistantOptions) {
    if (!options.userId)
      throw new Error(
        "Local history requires userId to isolate signed-in users",
      );
    this.userId = options.userId;
    this.database = new Promise((resolve, reject) => {
      const request = indexedDB.open(
        `ai-assistant:${encodeURIComponent(this.userId)}`,
        2,
      );
      request.onupgradeneeded = () => {
        const db = request.result;
        const indexes = db.createObjectStore("historyIndex", {
          keyPath: "userId",
        });
        const messages = db.createObjectStore("messages", { keyPath: "id" });
        if (db.objectStoreNames.contains("conversations")) {
          const index: LocalIndex = { userId: this.userId, isHistoryArray: [] };
          const cursor = request
            .transaction!.objectStore("conversations")
            .openCursor();
          cursor.onsuccess = () => {
            const item = cursor.result;
            if (item) {
              const { messages: items, ...metadata } = item.value;
              if (metadata.expiresAt > Date.now()) {
                index.isHistoryArray.push(metadata);
                messages.put({ id: metadata.id, items });
              }
              item.continue();
            } else {
              indexes.put(index);
              db.deleteObjectStore("conversations");
            }
          };
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  private async read<T>(store: string, id: string): Promise<T | undefined> {
    const db = await this.database;
    return new Promise((resolve, reject) => {
      const request = db
        .transaction(store, "readonly")
        .objectStore(store)
        .get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  /** Metadata and message writes share one transaction, preserving concurrent rename/pin updates. */
  private async update<T>(
    action: (index: LocalIndex, messages: IDBObjectStore) => T,
  ): Promise<T> {
    const db = await this.database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["historyIndex", "messages"], "readwrite");
      const indexes = tx.objectStore("historyIndex"),
        messages = tx.objectStore("messages");
      const request = indexes.get(this.userId);
      let result: T, failure: unknown;
      request.onsuccess = () => {
        try {
          const index: LocalIndex = request.result ?? {
            userId: this.userId,
            isHistoryArray: [],
          };
          result = action(index, messages);
          indexes.put(index);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(failure ?? tx.error);
      tx.onabort = () =>
        reject(failure ?? tx.error ?? new Error("History transaction aborted"));
    });
  }
  private expiry() {
    return (
      Date.now() +
      Math.max(1, Math.min(3650, this.options.retentionDays ?? 30)) * 86400000
    );
  }
  private async index() {
    const index = (await this.read<LocalIndex>(
      "historyIndex",
      this.userId,
    )) ?? { userId: this.userId, isHistoryArray: [] };
    if (index.isHistoryArray.some((c) => c.expiresAt <= Date.now()))
      await this.update((current, messages) => {
        current.isHistoryArray = current.isHistoryArray.filter((c) => {
          if (c.expiresAt > Date.now()) return true;
          messages.delete(c.id);
          return false;
        });
      });
    return index.isHistoryArray.filter((c) => c.expiresAt > Date.now());
  }
  async list(query = "") {
    const q = query.toLocaleLowerCase(),
      rows = await this.index();
    const matches = new Set<string>();
    if (q) {
      // Message bytes are read only for explicit content searches or a selected chat.
      const db = await this.database;
      const all = await new Promise<LocalMessages[]>((resolve, reject) => {
        const req = db
          .transaction("messages", "readonly")
          .objectStore("messages")
          .getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      all.forEach((row) => {
        if (row.items.some((m) => m.content.toLocaleLowerCase().includes(q)))
          matches.add(row.id);
      });
    }
    return rows
      .filter(
        (c) =>
          !q || c.title.toLocaleLowerCase().includes(q) || matches.has(c.id),
      )
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          b.updatedAt.localeCompare(a.updatedAt),
      )
      .map(({ expiresAt: _expiry, ...c }) => c);
  }
  async create() {
    const time = new Date().toISOString();
    const row: LocalConversation = {
      id: crypto.randomUUID(),
      title: "New chat",
      createdAt: time,
      updatedAt: time,
      expiresAt: this.expiry(),
    };
    await this.update((index, messages) => {
      index.isHistoryArray.push(row);
      messages.put({ id: row.id, items: [] });
    });
    return {
      id: row.id,
      title: row.title,
      pinned: row.pinned,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
  async messages(id: string, cursor = "") {
    if (!(await this.index()).some((c) => c.id === id))
      throw new Error("Conversation not found or expired");
    const row = await this.read<LocalMessages>("messages", id),
      items = row?.items ?? [];
    const offset = Number(cursor) || 0,
      end = items.length - offset;
    return {
      items: items.slice(Math.max(0, end - 40), end),
      cursor: end > 40 ? String(offset + 40) : undefined,
    };
  }
  async patch(
    id: string,
    patch: Partial<Pick<AssistantConversation, "title" | "pinned">>,
  ) {
    await this.update((index) => {
      const row = index.isHistoryArray.find(
        (c) => c.id === id && c.expiresAt > Date.now(),
      );
      if (!row) throw new Error("Conversation not found");
      Object.assign(row, patch, { updatedAt: new Date().toISOString() });
    });
  }
  async save(id: string, items: AssistantMessage[]) {
    await this.update((index, messages) => {
      const row = index.isHistoryArray.find(
        (c) => c.id === id && c.expiresAt > Date.now(),
      );
      if (!row) throw new Error("Conversation not found");
      row.updatedAt = new Date().toISOString();
      row.expiresAt = this.expiry();
      if (row.title === "New chat")
        row.title =
          items
            .find((m) => m.role === "user")
            ?.content.trim()
            .split(/\s+/)
            .slice(0, 6)
            .join(" ")
            .slice(0, 120) || row.title;
      const request = messages.get(id);
      request.onsuccess = () => {
        const map = new Map<string, AssistantMessage>(
          (request.result?.items ?? []).map((m: AssistantMessage) => [m.id, m]),
        );
        items.forEach((m) => map.set(m.id, m));
        messages.put({ id, items: [...map.values()] });
      };
    });
  }
  async delete(id?: string) {
    await this.update((index, messages) => {
      if (id) {
        index.isHistoryArray = index.isHistoryArray.filter((c) => c.id !== id);
        messages.delete(id);
      } else {
        index.isHistoryArray = [];
        messages.clear();
      }
    });
  }
  async close() {
    (await this.database).close();
  }
}
