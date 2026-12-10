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

/** Native top-layer popovers stay inside the viewport, including in narrow sidebars. */
export function openAnchoredPopover(
  popup: HTMLElement,
  anchor: HTMLElement,
  width = 300,
) {
  popup.style.width = `${Math.min(width, innerWidth - 24)}px`;
  if (!popup.matches(":popover-open")) popup.showPopover();
  const rect = anchor.getBoundingClientRect(),
    size = popup.getBoundingClientRect();
  popup.style.left = `${Math.max(12, Math.min(innerWidth - size.width - 12, rect.left))}px`;
  popup.style.top = `${Math.max(12, Math.min(innerHeight - size.height - 12, rect.bottom + 8 + size.height <= innerHeight - 12 ? rect.bottom + 8 : rect.top - size.height - 8))}px`;
}
