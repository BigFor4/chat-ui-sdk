import type { Attachment, UploadHandler } from "../types";
import { id, errorText } from "./EventEmitter";
export class UploadManager {
  private prepared = new Set<Attachment>();
  private controllers = new Map<Attachment, AbortController>();
  constructor(
    private handler: UploadHandler | undefined,
    private maxSize = 20 * 1024 * 1024,
    private allowed: string[] = [],
  ) {}
  configure(
    handler: UploadHandler | undefined,
    maxSize = 20 * 1024 * 1024,
    allowed: string[] = [],
  ): void {
    if (this.handler !== handler) {
      for (const [attachment, controller] of this.controllers) {
        controller.abort();
        attachment.status = "pending";
        attachment.progress = 0;
      }
      this.controllers.clear();
    }
    this.handler = handler;
    this.maxSize = maxSize;
    this.allowed = allowed;
  }
  prepare(file: File): Attachment {
    if (file.size > this.maxSize)
      throw new Error(`File exceeds ${this.maxSize} bytes: ${file.name}`);
    if (
      this.allowed.length &&
      !this.allowed.some((t) =>
        t.startsWith(".")
          ? file.name.toLowerCase().endsWith(t.toLowerCase())
          : t.endsWith("/*")
            ? file.type.startsWith(t.slice(0, -1))
            : t === file.type,
      )
    )
      throw new Error(`Unsupported file type: ${file.type || file.name}`);
    const attachment: Attachment = {
      id: id(),
      name: file.name,
      size: file.size,
      type: file.type,
      file,
      status: "pending",
      progress: 0,
      ...(/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type)
        ? { previewUrl: URL.createObjectURL(file) }
        : {}),
    };
    this.prepared.add(attachment);
    return attachment;
  }
  async upload(attachment: Attachment, changed: () => void): Promise<void> {
    if (attachment.status === "uploaded") return;
    if (!this.handler || !attachment.file)
      throw new Error("A host upload callback is required");
    const controller = new AbortController();
    this.controllers.set(attachment, controller);
    attachment.status = "uploading";
    attachment.error = undefined;
    changed();
    try {
      const result = await this.handler(
        attachment.file,
        controller.signal,
        (p) => {
          if (controller.signal.aborted) return;
          attachment.progress = Math.min(100, Math.max(0, p));
          changed();
        },
      );
      if (controller.signal.aborted) return;
      Object.assign(attachment, result, { status: "uploaded", progress: 100 });
    } catch (e) {
      if (!controller.signal.aborted) {
        attachment.status = "failed";
        attachment.error = errorText(e);
      }
    } finally {
      if (this.controllers.get(attachment) === controller)
        this.controllers.delete(attachment);
      changed();
    }
  }
  cancel(attachment: Attachment): void {
    this.controllers.get(attachment)?.abort();
    this.controllers.delete(attachment);
  }
  dispose(): void {
    for (const attachment of [...this.prepared]) this.release(attachment);
  }
  release(attachment: Attachment): void {
    this.cancel(attachment);
    if (this.prepared.delete(attachment) && attachment.previewUrl)
      URL.revokeObjectURL(attachment.previewUrl);
  }
}
