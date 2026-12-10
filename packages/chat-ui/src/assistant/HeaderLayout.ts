import type { AssistantOptions } from "./types";
/** Measures the host header without changing any host layout or styles. */
export class HeaderLayout {
  private host?: HTMLElement;
  private sizeObserver?: ResizeObserver;
  private pageObserver?: MutationObserver;
  private frame?: number;
  constructor(
    private panel: HTMLElement,
    private options: AssistantOptions["header"],
  ) {
    this.bind();
    if (options?.height === "auto") {
      this.pageObserver = new MutationObserver(() => {
        if (this.host?.isConnected || this.frame !== undefined) return;
        this.frame = requestAnimationFrame(() => {
          this.frame = undefined;
          this.bind();
        });
      });
      this.pageObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }
  }
  private bind() {
    if (this.options?.height === "auto") {
      const next = document.querySelector<HTMLElement>(
        this.options.hostSelector ?? "header",
      );
      if (next !== this.host) {
        this.sizeObserver?.disconnect();
        this.host = next ?? undefined;
        if (this.host) {
          this.sizeObserver = new ResizeObserver(() => this.measure());
          this.sizeObserver.observe(this.host);
        }
      }
    }
    this.measure();
  }
  private measure() {
    const requested = this.options?.height;
    const measured =
      requested === "auto"
        ? this.host?.getBoundingClientRect().height
        : requested;
    const height =
      typeof measured === "number" && Number.isFinite(measured) && measured > 0
        ? measured
        : (this.options?.fallbackHeight ?? 64);
    this.panel.style.setProperty(
      "--assistant-header-height",
      `${Math.max(40, Math.min(160, height))}px`,
    );
  }
  destroy() {
    this.sizeObserver?.disconnect();
    this.pageObserver?.disconnect();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
  }
}
