import type { AgentOptions } from "./types";
export interface PageElement {
  id: string;
  role: string;
  name: string;
  value?: string;
  disabled: boolean;
  checked?: boolean;
  expanded?: boolean;
  visible: boolean;
  options?: { value: string; label: string }[];
}
export interface PageSnapshot {
  url: string;
  title: string;
  elements: PageElement[];
  truncated: boolean;
}
const INTERACTIVE =
  'button,a[href],input,select,textarea,summary,dialog[open],[role=menu],[role=listbox],[role="button"],[role="tab"],[role="menuitem"],[role="dialog"],[role="checkbox"],[role="radio"],[role="combobox"],[contenteditable="true"]';
const sensitive =
  /password|passwd|secret|token|api[-_ ]?key|private[-_ ]?key|authorization|one-time|cc-|credit.?card|cvc|cvv|ssn|iban|routing.?number|bank.?account/i;
export function routeAllowed(path: string, options: AgentOptions = {}) {
  const match = (pattern: string) =>
    new RegExp(
      "^" +
        pattern
          .split("*")
          .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*") +
        "$",
    ).test(path);
  return (
    !(options.routes?.deny ?? []).some(match) &&
    (!options.routes?.allow?.length || options.routes.allow.some(match))
  );
}
function ancestors(node: Element): Element[] {
  const result: Element[] = [];
  let current: Element | null = node;
  while (current) {
    result.push(current);
    const root = current.getRootNode();
    current =
      current.parentElement ??
      (root.nodeType === 11 && "host" in root
        ? (root as ShadowRoot).host
        : null);
  }
  const frame = node.ownerDocument.defaultView?.frameElement;
  if (frame) result.push(...ancestors(frame));
  return result;
}
export class PageInspector {
  private ids = new WeakMap<Element, string>();
  private registry = new Map<string, Element>();
  private next = 0;
  constructor(
    readonly options: AgentOptions = {},
    readonly document: Document = window.document,
  ) {
    // Fail at initialization rather than silently weakening an invalid selector policy.
    [
      ...(options.ignoreSelectors ?? []),
      ...(options.allowSelectors ?? []),
      ...(options.requireConfirmation ?? []),
    ].forEach((s) => document.querySelector(s));
  }
  allowed(node: Element): boolean {
    const chain = ancestors(node);
    if (
      !node.isConnected ||
      !routeAllowed(
        node.ownerDocument.location.protocol === "about:"
          ? this.document.location.pathname
          : node.ownerDocument.location.pathname,
        this.options,
      ) ||
      !routeAllowed(this.document.location.pathname, this.options)
    )
      return false;
    if (
      chain.some(
        (n) =>
          n.matches(
            '[data-ai-ignore],[data-ai-assistant],input[type="password"],[hidden],[inert]',
          ) || (this.options.ignoreSelectors ?? []).some((s) => n.matches(s)),
      )
    )
      return false;
    if (
      sensitive.test(
        [
          node.getAttribute("autocomplete"),
          node.getAttribute("name"),
          node.id,
          node.getAttribute("aria-label"),
        ].join(" "),
      )
    )
      return false;
    if (
      this.options.allowSelectors?.length &&
      !chain.some(
        (n) =>
          n.hasAttribute("data-ai-allow") ||
          this.options.allowSelectors!.some((s) => n.matches(s)),
      )
    )
      return false;
    return true;
  }
  visible(node: Element) {
    if (!node.getClientRects().length) return false;
    return ancestors(node).every((n) => {
      const style = n.ownerDocument.defaultView!.getComputedStyle(n);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.visibility !== "collapse" &&
        style.opacity !== "0"
      );
    });
  }
  name(node: Element) {
    const safeText = (source: Element) => {
      const clone = source.cloneNode(true) as Element;
      clone
        .querySelectorAll("[data-ai-ignore],input,textarea,select,script,style")
        .forEach((n) => n.remove());
      for (const selector of this.options.ignoreSelectors ?? [])
        clone.querySelectorAll(selector).forEach((n) => n.remove());
      return clone.textContent?.trim() ?? "";
    };
    const labels = (node as HTMLInputElement).labels;
    const labelled = (node.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) =>
        (node.getRootNode() as Document | ShadowRoot).getElementById(id),
      )
      .filter((n): n is HTMLElement => !!n && this.allowed(n));
    return (
      node.getAttribute("aria-label") ||
      labelled.map(safeText).join(" ") ||
      (labels &&
        Array.from(labels)
          .filter((n) => this.allowed(n))
          .map(safeText)
          .join(" ")) ||
      node.getAttribute("placeholder") ||
      safeText(node) ||
      node.getAttribute("title") ||
      node.getAttribute("name") ||
      node.tagName.toLowerCase()
    )
      .replace(/\s+/g, " ")
      .slice(0, 160);
  }
  snapshot(): PageSnapshot {
    this.registry.clear();
    const elements: PageElement[] = [];
    const inViewport = new Set<string>();
    let truncated = false;
    const visit = (root: Document | ShadowRoot) => {
      for (const node of root.querySelectorAll("*")) {
        if (!this.allowed(node)) continue;
        if (node.shadowRoot) visit(node.shadowRoot);
        if (node.tagName === "IFRAME") {
          try {
            const doc = (node as HTMLIFrameElement).contentDocument;
            if (doc) visit(doc);
          } catch {
            /* Cross-origin frames are intentionally excluded. */
          }
        }
        if (!node.matches(INTERACTIVE) || !this.visible(node)) continue;
        if (elements.length >= 2000) {
          truncated = true;
          continue;
        }
        let id = this.ids.get(node);
        if (!id) {
          id = `ai-${++this.next}`;
          this.ids.set(node, id);
        }
        this.registry.set(id, node);
        const rect = node.getBoundingClientRect(),
          view = node.ownerDocument.defaultView!;
        if (
          rect.bottom > 0 &&
          rect.top < view.innerHeight &&
          rect.right > 0 &&
          rect.left < view.innerWidth
        )
          inViewport.add(id);
        const input = node as HTMLInputElement;
        const role =
          node.getAttribute("role") ||
          (node.tagName === "INPUT" ? input.type : node.tagName.toLowerCase());
        const item: PageElement = {
          id,
          role,
          name: this.name(node),
          disabled: node.matches(':disabled,[aria-disabled="true"]'),
          visible: true,
        };
        if (["INPUT", "TEXTAREA", "SELECT"].includes(node.tagName))
          item.value = String(input.value ?? "").slice(0, 500);
        if (
          node.matches(
            "input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]",
          )
        )
          item.checked =
            input.checked ?? node.getAttribute("aria-checked") === "true";
        if (node.hasAttribute("aria-expanded"))
          item.expanded = node.getAttribute("aria-expanded") === "true";
        if (node.tagName === "SELECT")
          item.options = Array.from((node as HTMLSelectElement).options)
            .slice(0, 80)
            .map((o) => ({
              value: o.value.slice(0, 120),
              label: o.label.slice(0, 120),
            }));
        elements.push(item);
      }
    };
    if (routeAllowed(this.document.location.pathname, this.options))
      visit(this.document);
    elements.sort(
      (a, b) => Number(inViewport.has(b.id)) - Number(inViewport.has(a.id)),
    );
    const selected = elements.slice(0, 250),
      ids = new Set(selected.map((e) => e.id));
    for (const id of this.registry.keys())
      if (!ids.has(id)) this.registry.delete(id);
    return {
      url: this.document.location.pathname,
      title: routeAllowed(this.document.location.pathname, this.options)
        ? this.document.title.slice(0, 160)
        : "",
      elements: selected,
      truncated: truncated || elements.length > 250,
    };
  }
  resolve(id: unknown): HTMLElement {
    this.snapshot();
    const node = this.registry.get(String(id));
    if (
      !node ||
      !this.allowed(node) ||
      !this.visible(node) ||
      node.matches(':disabled,[aria-disabled="true"]')
    )
      throw new Error("Element is unavailable or blocked by the host policy");
    return node as HTMLElement;
  }
}
