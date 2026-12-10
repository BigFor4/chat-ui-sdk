import type { Attachment, Conversation, HistoryProvider } from "../types";
export class HistoryManager {
  controlled = false;
  items: Conversation[] = [];
  cursor?: string;
  loading = false;
  error?: string;
  private drafts = new Map<
    string,
    { text: string; attachments: Attachment[] }
  >();
  private revisions = new Map<string, number>();
  private renames = new Map<string, Promise<void>>();
  constructor(public provider: HistoryProvider) {}
  revision(id: string): number {
    return this.revisions.get(id) ?? 0;
  }
  private providerVersion = 0;
  private listVersion = 0;
  setProvider(provider: HistoryProvider): void {
    this.providerVersion++;
    this.listVersion++;
    this.provider = provider;
    this.cursor = undefined;
    this.error = undefined;
    this.loading = false;
  }
  async list(more = false): Promise<void> {
    const version = ++this.listVersion;
    this.loading = true;
    this.error = undefined;
    try {
      const page = await this.provider.list(more ? this.cursor : undefined);
      if (version !== this.listVersion) return;
      this.items = [
        ...new Map(
          [...(more ? this.items : []), ...page.items].map((c) => [c.id, c]),
        ).values(),
      ];
      this.cursor = page.cursor;
    } catch (e) {
      if (version !== this.listVersion) return;
      this.error = e instanceof Error ? e.message : "History failed";
      throw e;
    } finally {
      if (version === this.listVersion) this.loading = false;
    }
  }
  draft(id: string): { text: string; attachments: Attachment[] } {
    if (!this.drafts.has(id))
      this.drafts.set(id, { text: "", attachments: [] });
    return this.drafts.get(id)!;
  }
  removeDraft(id: string): void {
    this.drafts.delete(id);
  }
  async create(title = "New conversation"): Promise<Conversation> {
    const version = this.providerVersion;
    const item = await this.provider.create(title);
    if (!item.transient && !this.controlled && version === this.providerVersion)
      this.items = [item, ...this.items];
    return item;
  }
  async rename(
    id: string,
    title: string,
    expectedRevision?: number,
  ): Promise<void> {
    if (!title.trim()) throw new Error("Title is required");
    if (
      expectedRevision !== undefined &&
      this.revision(id) !== expectedRevision
    )
      return;
    const provider = this.provider,
      providerVersion = this.providerVersion;
    const revision = this.revision(id) + 1;
    this.revisions.set(id, revision);
    const task = (this.renames.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        if (providerVersion !== this.providerVersion) return;
        // A later manual rename supersedes an automatic title waiting in the queue.
        if (expectedRevision !== undefined && this.revision(id) !== revision)
          return;
        await provider.rename(id, title.trim());
        if (
          !this.controlled &&
          providerVersion === this.providerVersion &&
          this.revision(id) === revision
        )
          this.items = this.items.map((c) =>
            c.id === id ? { ...c, title: title.trim() } : c,
          );
      });
    this.renames.set(id, task);
    try {
      await task;
    } finally {
      if (this.renames.get(id) === task) this.renames.delete(id);
    }
  }
  async delete(id: string): Promise<void> {
    const provider = this.provider,
      version = this.providerVersion;
    this.revisions.set(id, this.revision(id) + 1);
    await this.renames.get(id)?.catch(() => {});
    if (version !== this.providerVersion) return;
    await provider.delete(id);
    if (version !== this.providerVersion) return;
    if (this.controlled) return;
    this.items = this.items.filter((c) => c.id !== id);
    this.removeDraft(id);
  }
}
