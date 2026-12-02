import type { Attachment } from "../../types";
export type PreviewKind =
  | "image"
  | "pdf"
  | "docx"
  | "spreadsheet"
  | "text"
  | "audio"
  | "video"
  | "unsupported";
export function previewKind(
  file: Pick<Attachment, "name" | "type">,
): PreviewKind {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (
    /^image\/(png|jpeg|gif|webp|avif|bmp|x-icon)$/.test(file.type) ||
    /^(png|jpe?g|gif|webp|avif|bmp|ico)$/.test(extension)
  )
    return "image";
  if (file.type === "application/pdf" || extension === "pdf") return "pdf";
  if (
    extension === "docx" ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  )
    return "docx";
  if (
    extension === "xlsx" ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  )
    return "spreadsheet";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/")) return "video";
  if (
    file.type.startsWith("text/") ||
    /^(txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|log|js|ts|tsx|jsx|html|css|scss|svg|sql|py|sh|c|cpp|h|java|ini|toml)$/.test(
      extension,
    )
  )
    return "text";
  return "unsupported";
}
export const formatBytes = (size: number): string =>
  size < 1024
    ? `${size} B`
    : size < 1024 * 1024
      ? `${(size / 1024).toFixed(1)} KB`
      : `${(size / 1024 / 1024).toFixed(1)} MB`;
