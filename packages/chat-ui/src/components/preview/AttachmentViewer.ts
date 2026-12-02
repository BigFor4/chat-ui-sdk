import { createTranslator, type Translate } from "../../i18n";
import type { Attachment, FilePreviewOptions } from "../../types";
import { element, button, safeUrl } from "../dom";
import { previewKind, formatBytes } from "./fileTypes";
import { errorText } from "../../core/EventEmitter";
/** One viewer per mounted widget. Closing cancels reads and revokes temporary URLs. */
export class AttachmentViewer {
  private closeCurrent?: () => void;
  currentAttachment?: Attachment;
  constructor(
    private host: HTMLElement,
    private options: FilePreviewOptions = {},
    private t: Translate = createTranslator(),
  ) {}
  close(): void {
    this.closeCurrent?.();
  }
  open(attachment: Attachment): void {
    this.close();
    this.currentAttachment = attachment;
    const t = this.t;
    const controller = new AbortController(),
      signal = controller.signal;
    const dialog = element("dialog", "chat-preview-modal");
    dialog.setAttribute("aria-label", t("preview", { name: attachment.name }));
    const header = element("header", "chat-preview-header"),
      title = element("div");
    title.append(
      element("strong", "", attachment.name),
      element(
        "span",
        "chat-preview-hint",
        `${attachment.type || t("file")} · ${formatBytes(attachment.size)}`,
      ),
    );
    const actions = element("div", "chat-preview-actions"),
      download = element("a", "chat-button", t("download"));
    download.setAttribute("aria-label", `${t("download")} ${attachment.name}`);
    download.download = attachment.name;
    download.hidden = true;
    actions.append(
      download,
      button(
        t("closePreview"),
        () => {
          dialog.close();
          close();
        },
        "×",
      ),
    );
    header.append(title, actions);
    const body = element("div", "chat-preview-body"),
      loading = element("p", "chat-preview-loading", t("loadingPreview"));
    loading.setAttribute("role", "status");
    body.append(loading);
    dialog.append(header, body);
    this.host.append(dialog);
    const urls: string[] = [];
    const previous =
      this.host.getRootNode() instanceof ShadowRoot
        ? (this.host.getRootNode() as ShadowRoot).activeElement
        : document.activeElement;
    const close = () => {
      if (signal.aborted) return;
      controller.abort();
      body
        .querySelectorAll("video,audio")
        .forEach((media) => (media as HTMLMediaElement).pause());
      urls.forEach((url) => URL.revokeObjectURL(url));
      dialog.remove();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
      this.closeCurrent = undefined;
      this.currentAttachment = undefined;
    };
    this.closeCurrent = close;
    dialog.onclose = close;
    dialog.oncancel = (e) => {
      e.preventDefault();
      dialog.close();
      close();
    };
    dialog.onclick = (e) => {
      if (e.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        ) {
          dialog.close();
          close();
        }
      }
    };
    dialog.showModal();
    const urlFor = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return url;
    };
    const fallback = () => {
      body.replaceChildren(
        element("div", "chat-preview-unsupported", t("unsupportedPreview")),
      );
    };
    void (async () => {
      const kind = previewKind(attachment);
      const max = this.options.maxBytes ?? 20 * 1024 * 1024;
      if (attachment.size > max)
        throw new Error(t("previewLimit", { size: formatBytes(max) }));
      let blob: Blob;
      if (attachment.file) blob = attachment.file;
      else if (this.options.loadFile)
        blob = await this.options.loadFile(attachment, signal);
      else {
        const url = safeUrl(attachment.url);
        if (!url) throw new Error(t("fileUnavailable"));
        const response = await fetch(url, {
          signal,
          redirect: "error",
          credentials: "same-origin",
        });
        if (!response.ok)
          throw new Error(`Unable to load file (HTTP ${response.status})`);
        const length = Number(response.headers.get("content-length"));
        if (length > max) throw new Error(t("fileTooLarge"));
        if (!response.body) throw new Error(t("emptyFile"));
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.length;
            if (size > max) throw new Error(t("fileTooLarge"));
            chunks.push(part.value);
          }
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        blob = new Blob(chunks, {
          type: response.headers.get("content-type") ?? attachment.type,
        });
      }
      if (signal.aborted) return;
      if (blob.size > max) throw new Error(t("fileTooLarge"));
      const url = urlFor(blob);
      download.href = url;
      download.hidden = false;
      if (
        this.options.render &&
        (await this.options.render({
          attachment,
          blob,
          container: body,
          signal,
        }))
      )
        return;
      if (signal.aborted) return;
      if (kind === "image") {
        const image = element("img", "chat-preview-image");
        image.alt = attachment.name;
        image.onload = () => {
          if (!signal.aborted) body.replaceChildren(image);
        };
        image.onerror = () => {
          if (!signal.aborted)
            body.replaceChildren(element("p", "chat-error", t("imageError")));
        };
        image.src = url;
      } else if (kind === "pdf") {
        const { renderPdf } = await import("./PdfPreview");
        if (!signal.aborted) await renderPdf(blob, body, signal, t);
      } else if (kind === "docx") {
        const { renderDocument } = await import("./DocumentPreview");
        if (!signal.aborted) await renderDocument(blob, body, signal);
      } else if (kind === "spreadsheet") {
        const { renderSpreadsheet } = await import("./SpreadsheetPreview");
        if (!signal.aborted) await renderSpreadsheet(blob, body, signal, t);
      } else if (kind === "text") {
        const text = await blob.slice(0, 1024 * 1024).text();
        if (signal.aborted) return;
        const pre = element("pre", "chat-preview-text", text);
        body.replaceChildren(pre);
        if (blob.size > 1024 * 1024)
          body.prepend(element("p", "chat-preview-hint", t("textTruncated")));
      } else if (kind === "audio" || kind === "video") {
        const media = element(kind, "chat-preview-media");
        media.controls = true;
        media.preload = "metadata";
        media.src = url;
        media.onerror = () => {
          if (!signal.aborted)
            body.append(element("p", "chat-error", t("mediaError")));
        };
        body.replaceChildren(media);
      } else fallback();
    })().catch((error) => {
      if (!signal.aborted)
        body.replaceChildren(
          element(
            "p",
            "chat-error",
            t("previewError", { error: errorText(error) }),
          ),
        );
    });
  }
}
