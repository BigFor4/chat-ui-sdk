import { withAbort } from "./async";
import { PageInspector, routeAllowed } from "./snapshot";
import type { ToolRequest } from "./protocol";
import type { AssistantOptions } from "./types";
export function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
/** Wait for a quiet DOM, bounded so animation and clocks cannot hang the agent. */
export async function settle(doc: Document, signal: AbortSignal) {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    let quiet: ReturnType<typeof setTimeout>;
    const done = () => {
      clearTimeout(quiet);
      clearTimeout(limit);
      observer.disconnect();
      signal.removeEventListener("abort", abort);
      resolve();
    };
    const abort = () => {
      done();
      reject(signal.reason);
    };
    const reset = () => {
      clearTimeout(quiet);
      quiet = setTimeout(done, 120);
    };
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            !(
              r.target instanceof Element &&
              r.target.closest("[data-ai-assistant],[data-ai-effect]")
            ),
        )
      )
        reset();
    });
    const limit = setTimeout(done, 1200);
    observer.observe(doc, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    signal.addEventListener("abort", abort, { once: true });
    reset();
  });
  signal.throwIfAborted();
}
export class ActionExecutor {
  constructor(
    readonly inspector: PageInspector,
    readonly options: AssistantOptions,
    readonly confirm: (
      message: string,
      signal: AbortSignal,
    ) => Promise<boolean>,
    readonly log: (message: string) => void,
  ) {}
  private risky(node: Element, tool: ToolRequest) {
    return (
      (this.options.agent?.requireConfirmation ?? []).some(
        (s) => node.matches(s) || !!node.closest(s),
      ) ||
      /delete|remove|erase|pay|purchase|checkout|password|sign.?out|log.?out|submit|send|save|xóa|xoá|thanh toán|mật khẩu|đăng xuất|lưu|gửi/i.test(
        this.inspector.name(node) + " " + node.getAttribute("href"),
      ) ||
      node.matches("[data-danger],input[type=submit],input[type=reset]") ||
      (node.tagName === "BUTTON" &&
        (node as HTMLButtonElement).type === "submit" &&
        !!(node as HTMLButtonElement).form) ||
      !!tool.input.submit ||
      (tool.name === "press_key" &&
        tool.input.key === "Enter" &&
        !!node.closest("form"))
    );
  }
  private click(node: HTMLElement) {
    const view = node.ownerDocument.defaultView!;
    for (const type of ["pointerdown", "mousedown"]) {
      const event = type.startsWith("pointer")
        ? new view.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerType: "mouse",
          })
        : new view.MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
          });
      if (!node.dispatchEvent(event)) return;
    }
    node.focus();
    node.dispatchEvent(
      new view.PointerEvent("pointerup", {
        bubbles: true,
        composed: true,
        pointerType: "mouse",
      }),
    );
    node.dispatchEvent(
      new view.MouseEvent("mouseup", { bubbles: true, composed: true }),
    );
    node.click();
  }
  private setter(node: HTMLElement, property: string, value: unknown) {
    // Bypass React's own value tracker and Vue's DOM wrapper using the native prototype.
    let prototype = Object.getPrototypeOf(node);
    while (prototype) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, property);
      if (descriptor?.set) {
        descriptor.set.call(node, value);
        return;
      }
      prototype = Object.getPrototypeOf(prototype);
    }
    throw new Error("Unsupported editable element");
  }
  private effect(node: HTMLElement) {
    const doc = node.ownerDocument;
    const box = doc.createElement("div");
    box.dataset.aiIgnore = "";
    box.dataset.aiEffect = "";
    const rect = node.getBoundingClientRect();
    const accent = this.options.appearance?.accent ?? "#dbe120";
    const primary = this.options.appearance?.primary ?? "#313b47";
    box.style.cssText = `position:fixed;pointer-events:none;z-index:2147483646;left:${rect.left - 4}px;top:${rect.top - 4}px;width:${rect.width + 8}px;height:${rect.height + 8}px;border:2px solid ${accent};border-radius:8px;box-shadow:0 0 0 5px color-mix(in srgb, ${accent} 20%, transparent)`;
    const cursor = doc.createElement("span");
    cursor.textContent = "✦";
    cursor.style.cssText = `position:absolute;right:-12px;bottom:-16px;font-size:24px;color:${primary};text-shadow:0 1px 3px white`;
    box.append(cursor);
    doc.body.append(box);
    return () => box.remove();
  }
  async execute(tool: ToolRequest, signal: AbortSignal) {
    const timeout = new AbortController();
    const abort = () => timeout.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    const timer = setTimeout(
      () => timeout.abort(new Error("Tool timed out")),
      this.options.agent?.toolTimeout ?? 15000,
    );
    try {
      return await withAbort(
        this.perform(tool, timeout.signal),
        timeout.signal,
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
  private async perform(tool: ToolRequest, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!this.options.agent?.enabled) throw new Error("UI agent is disabled");
    if (!routeAllowed(location.pathname, this.options.agent))
      throw new Error("Current route is blocked");
    if (this.options.agent?.readOnly && tool.name !== "read_page")
      throw new Error("This assistant is read-only");
    const a = tool.input;
    if (tool.name === "ask_user_confirmation")
      return {
        ok: true,
        confirmed: await this.confirm(
          String(a.message ?? "").slice(0, 500),
          signal,
        ),
        snapshot: this.inspector.snapshot(),
      };
    if (tool.name === "read_page")
      return { ok: true, snapshot: this.inspector.snapshot() };
    if (tool.name === "navigate") {
      const url = new URL(String(a.path), location.href);
      if (
        url.origin !== location.origin ||
        !routeAllowed(url.pathname, this.options.agent) ||
        !String(a.path).startsWith("/") ||
        String(a.path).startsWith("//")
      )
        throw new Error("Navigation is restricted to allowed host routes");
      if (
        !(await this.confirm(
          `Navigate to ${url.pathname}? Unsaved changes may be lost.`,
          signal,
        ))
      )
        throw new Error("User declined navigation");
      signal.throwIfAborted();
      if (!this.options.navigate)
        throw new Error("Host must supply an SPA navigate callback");
      await this.options.navigate(url.pathname + url.search + url.hash);
    } else if (tool.name === "wait_for") {
      const until =
        Date.now() + Math.min(10000, Math.max(0, Number(a.timeout) || 3000));
      const condition = a.condition as
        | { id?: string; text?: string; state?: string }
        | undefined;
      if (!condition || (!condition.id && !condition.text))
        throw new Error("wait_for requires an element id or text");
      while (true) {
        signal.throwIfAborted();
        const page = this.inspector.snapshot();
        const found = page.elements.some(
          (n) =>
            (!condition.id || n.id === condition.id) &&
            (!condition.text || n.name.includes(condition.text)),
        );
        if (condition.state === "hidden" ? !found : found) break;
        if (Date.now() >= until) throw new Error("wait_for timed out");
        await pause(100, signal);
      }
    } else {
      let node: HTMLElement;
      if (tool.name === "scroll" && !a.id)
        node = this.inspector.document.documentElement;
      else if (tool.name === "press_key" && !a.id) {
        const focused = this.inspector.document.activeElement;
        if (
          !focused ||
          !this.inspector.allowed(focused) ||
          !this.inspector.visible(focused)
        )
          throw new Error("No allowed focused host element; supply an id");
        node = focused as HTMLElement;
      } else node = this.inspector.resolve(a.id);
      const anchor = node.closest("a[href]") as HTMLAnchorElement | null;
      if (
        anchor &&
        ["click", "open_modal", "close_modal", "press_key"].includes(tool.name)
      ) {
        const url = new URL(anchor.href, location.href);
        if (
          url.origin !== location.origin ||
          !routeAllowed(url.pathname, this.options.agent)
        )
          throw new Error("Link destination is blocked by the host policy");
        if (anchor.hasAttribute("download") || anchor.target === "_blank") {
          if (
            !(await this.confirm(
              "Open this link or download this file?",
              signal,
            ))
          )
            throw new Error("User declined link");
        }
      }
      const action = `${tool.name}: ${a.id ? this.inspector.name(node) : String(a.direction ?? a.key ?? "")}`;
      this.log(action);
      if (
        this.risky(node, tool) &&
        !(await this.confirm(
          `The assistant wants to perform ${action}. Do you allow this action?`,
          signal,
        ))
      )
        throw new Error("User declined this action");
      signal.throwIfAborted();
      // Consent is scoped to the same node; page changes cannot replace its target.
      if (a.id && this.inspector.resolve(a.id) !== node)
        throw new Error("Target changed while confirming");
      if (!this.inspector.allowed(node))
        throw new Error("Target is no longer allowed");
      node.scrollIntoView?.({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      });
      const remove = this.effect(node);
      try {
        await pause(160, signal);
        if (
          !node.isConnected ||
          !this.inspector.allowed(node) ||
          node.matches(':disabled,[aria-disabled="true"]')
        )
          throw new Error("Target changed before action");
        const view = node.ownerDocument.defaultView!;
        const event = (type: string) =>
          new view.Event(type, { bubbles: true, composed: true });
        switch (tool.name) {
          case "click":
          case "open_modal":
          case "close_modal":
            this.click(node);
            break;
          case "hover":
            node.dispatchEvent(
              new view.PointerEvent("pointerover", {
                bubbles: true,
                composed: true,
              }),
            );
            node.dispatchEvent(
              new view.MouseEvent("mouseover", {
                bubbles: true,
                composed: true,
              }),
            );
            node.dispatchEvent(
              new view.MouseEvent("mouseenter", { bubbles: false }),
            );
            break;
          case "type": {
            if (
              !node.matches(
                "input:not([type=file]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]",
              ) ||
              (node as HTMLInputElement).readOnly
            )
              throw new Error("Element is not editable");
            const text = String(a.text ?? "");
            if (text.length > 12000) throw new Error("Text exceeds limit");
            node.focus();
            const before = new view.InputEvent("beforeinput", {
              bubbles: true,
              composed: true,
              cancelable: true,
              inputType: "insertText",
              data: text,
            });
            if (!node.dispatchEvent(before))
              throw new Error("Host rejected text input");
            node.dispatchEvent(
              new view.KeyboardEvent("keydown", {
                key: text.length === 1 ? text : "Unidentified",
                bubbles: true,
              }),
            );
            if (node.isContentEditable)
              node.textContent =
                (a.clear === false ? node.textContent : "") + text;
            else
              this.setter(
                node,
                "value",
                (a.clear === false ? (node as HTMLInputElement).value : "") +
                  text,
              );
            node.dispatchEvent(
              new view.InputEvent("input", {
                bubbles: true,
                composed: true,
                inputType: "insertText",
                data: text,
              }),
            );
            node.dispatchEvent(event("change"));
            node.dispatchEvent(
              new view.KeyboardEvent("keyup", {
                key: text.length === 1 ? text : "Unidentified",
                bubbles: true,
              }),
            );
            if (a.submit) (node as HTMLInputElement).form?.requestSubmit();
            break;
          }
          case "select":
            if (
              node.tagName !== "SELECT" ||
              !Array.from((node as HTMLSelectElement).options).some(
                (o) =>
                  o.value === a.value &&
                  !o.disabled &&
                  !(
                    o.parentElement?.tagName === "OPTGROUP" &&
                    (o.parentElement as HTMLOptGroupElement).disabled
                  ),
              )
            )
              throw new Error("Select option unavailable");
            node.focus();
            this.setter(node, "value", String(a.value));
            node.dispatchEvent(event("input"));
            node.dispatchEvent(event("change"));
            break;
          case "check":
            if (
              !node.matches(
                "input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]",
              ) ||
              typeof a.checked !== "boolean"
            )
              throw new Error("Expected a checkbox and boolean checked");
            if (
              (node.matches("input")
                ? (node as HTMLInputElement).checked
                : node.getAttribute("aria-checked") === "true") !== a.checked
            )
              this.click(node);
            break;
          case "press_key": {
            const key = String(a.key);
            if (
              ![
                "Enter",
                "Escape",
                "Tab",
                "ArrowUp",
                "ArrowDown",
                "ArrowLeft",
                "ArrowRight",
                " ",
                "Backspace",
                "Delete",
              ].includes(key)
            )
              throw new Error("Unsupported key");
            node.focus();
            const accepted = node.dispatchEvent(
              new view.KeyboardEvent("keydown", {
                key,
                bubbles: true,
                cancelable: true,
                composed: true,
              }),
            );
            if (accepted && key === "Enter") {
              if (node.matches("button,a[href]")) this.click(node);
              else (node as HTMLInputElement).form?.requestSubmit();
            }
            if (
              accepted &&
              key === " " &&
              node.matches("button,input[type=checkbox],input[type=radio]")
            )
              this.click(node);
            if (accepted && key === "Tab") {
              const nodes = this.inspector
                .snapshot()
                .elements.map((e) => {
                  try {
                    return this.inspector.resolve(e.id);
                  } catch {
                    return undefined;
                  }
                })
                .filter((n): n is HTMLElement => !!n && n.tabIndex >= 0);
              nodes[(nodes.indexOf(node) + 1) % nodes.length]?.focus();
            }
            if (
              accepted &&
              ["Backspace", "Delete"].includes(key) &&
              node.matches("input,textarea") &&
              !(node as HTMLInputElement).readOnly
            ) {
              const input = node as HTMLInputElement,
                value = input.value;
              const start = input.selectionStart ?? value.length,
                end = input.selectionEnd ?? start;
              const from =
                start === end && key === "Backspace"
                  ? Math.max(0, start - 1)
                  : start;
              const to =
                start === end && key === "Delete"
                  ? Math.min(value.length, end + 1)
                  : end;
              this.setter(
                node,
                "value",
                value.slice(0, from) + value.slice(to),
              );
              node.dispatchEvent(
                new view.InputEvent("input", {
                  bubbles: true,
                  composed: true,
                  inputType:
                    key === "Backspace"
                      ? "deleteContentBackward"
                      : "deleteContentForward",
                }),
              );
              node.dispatchEvent(event("change"));
            }
            if (
              accepted &&
              ["ArrowUp", "ArrowDown"].includes(key) &&
              node.tagName === "SELECT"
            ) {
              const select = node as HTMLSelectElement;
              const next =
                select.options[
                  select.selectedIndex + (key === "ArrowDown" ? 1 : -1)
                ];
              if (next && !next.disabled) {
                this.setter(node, "value", next.value);
                node.dispatchEvent(event("input"));
                node.dispatchEvent(event("change"));
              }
            }
            node.dispatchEvent(
              new view.KeyboardEvent("keyup", {
                key,
                bubbles: true,
                composed: true,
              }),
            );
            break;
          }
          case "scroll": {
            const amount =
              (a.direction === "up" || a.direction === "left" ? -1 : 1) * 500;
            if (a.id)
              node.scrollBy({
                top:
                  a.direction === "left" || a.direction === "right"
                    ? 0
                    : amount,
                left:
                  a.direction === "left" || a.direction === "right"
                    ? amount
                    : 0,
                behavior: "instant",
              });
            else view.scrollBy({ top: amount, behavior: "instant" });
            break;
          }
          default:
            throw new Error("Unknown tool");
        }
        await settle(node.ownerDocument, signal);
      } finally {
        remove();
      }
    }
    await settle(this.inspector.document, signal);
    return { ok: true, snapshot: this.inspector.snapshot() };
  }
}
