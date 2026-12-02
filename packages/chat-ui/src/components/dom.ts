export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function button(
  label: string,
  action: () => void,
  icon?: string,
): HTMLButtonElement {
  const node = element("button", "chat-button", icon ?? label);
  node.type = "button";
  node.title = label;
  node.setAttribute("aria-label", label);
  node.onclick = action;
  return node;
}
export function safeUrl(
  value: string | undefined,
  allowBlob = false,
): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value, document.baseURI);
    if (url.username || url.password) return;
    if (
      ["http:", "https:"].includes(url.protocol) ||
      (allowBlob && url.protocol === "blob:")
    )
      return url.href;
  } catch {
    /* Invalid URLs are omitted. */
  }
  return;
}
