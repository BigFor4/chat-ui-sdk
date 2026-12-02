import DOMPurify from "dompurify";
import { element } from "../dom";
/** DOCX is converted locally and sanitized; document scripts, links and embedded media are discarded. */
export async function renderDocument(
  blob: Blob,
  container: HTMLElement,
  signal: AbortSignal,
): Promise<void> {
  const mammoth = await import("mammoth/mammoth.browser");
  const result = await mammoth.convertToHtml(
    { arrayBuffer: await blob.arrayBuffer() },
    { includeEmbeddedStyleMap: false, externalFileAccess: false },
  );
  if (signal.aborted) return;
  const document = element("div", "chat-document-preview");
  document.innerHTML = DOMPurify.sanitize(result.value, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "strong",
      "em",
      "u",
      "s",
      "ul",
      "ol",
      "li",
      "table",
      "thead",
      "tbody",
      "tr",
      "td",
      "th",
      "blockquote",
      "pre",
      "code",
      "span",
      "sup",
      "sub",
    ],
    ALLOWED_ATTR: ["colspan", "rowspan"],
  });
  container.replaceChildren(document);
}
