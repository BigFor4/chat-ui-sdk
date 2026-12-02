import type { ChatMessage } from "../types";

/** Extract a compact topic without sending content to an external AI service. */
export function summarizeConversationTitle(
  message: Pick<ChatMessage, "content" | "attachments">,
): string {
  const plain = message.content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^[\s#>*_`-]+|[*_`]/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:(?:xin chào|chào bạn|hello|hi|hey)[,.!\s]+)?(?:(?:bạn có thể|hãy|vui lòng|giúp (?:tôi|mình)|please|can you|could you)\s+)+/iu,
      "",
    )
    .replace(/^(?:xin chào|chào bạn|hello|hi|hey)[,.!\s]+/iu, "");
  const topic =
    plain
      .split(/(?<=[.!?])\s+/u)[0]
      ?.replace(/[.!?]+$/, "")
      .trim() ||
    (message.attachments.length
      ? `File: ${message.attachments.map((file) => file.name).join(", ")}`
      : "New conversation");
  const words = topic.split(/\s+/u);
  let title = words.slice(0, 10).join(" ");
  const shortened = words.length > 10 || Array.from(title).length > 64;
  if (Array.from(title).length > 64)
    title =
      Array.from(title)
        .slice(0, 63)
        .join("")
        .replace(/\s+\S*$/, "") || Array.from(title).slice(0, 63).join("");
  title = title.charAt(0).toLocaleUpperCase() + title.slice(1);
  return title + (shortened ? "…" : "");
}
