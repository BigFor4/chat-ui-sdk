/** Geometry-only preference. Never stores chat or authentication data. */
export class LauncherPosition {
  private lifetime = new AbortController();
  private ratios?: { x: number; y: number };
  private drag?: {
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
  };
  private suppressUntil = 0;
  constructor(
    private button: HTMLButtonElement,
    private key: string,
  ) {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        value &&
        Number.isFinite(value.x) &&
        Number.isFinite(value.y) &&
        value.x >= 0 &&
        value.x <= 1 &&
        value.y >= 0 &&
        value.y <= 1
      )
        this.ratios = value;
    } catch {
      /* Restricted storage does not prevent opening the assistant. */
    }
    button.style.right = "auto";
    button.style.bottom = "auto";
    button.setAttribute(
      "aria-description",
      "Drag to move. Use Alt and arrow keys to move with the keyboard.",
    );
    button.addEventListener(
      "click",
      (event) => {
        if (event.detail && performance.now() < this.suppressUntil) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      { capture: true, signal: this.lifetime.signal },
    );
    button.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const rect = button.getBoundingClientRect();
        this.drag = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          left: rect.left,
          top: rect.top,
          moved: false,
        };
        button.setPointerCapture(event.pointerId);
      },
      { signal: this.lifetime.signal },
    );
    button.addEventListener(
      "pointermove",
      (event) => {
        if (!this.drag || this.drag.id !== event.pointerId) return;
        const dx = event.clientX - this.drag.x,
          dy = event.clientY - this.drag.y;
        if (Math.hypot(dx, dy) > 5) this.drag.moved = true;
        if (this.drag.moved) {
          button.classList.add("is-dragging");
          this.move(this.drag.left + dx, this.drag.top + dy);
        }
      },
      { signal: this.lifetime.signal },
    );
    const end = () => {
      if (this.drag?.moved) {
        this.suppressUntil = performance.now() + 400;
        this.save();
      }
      this.drag = undefined;
      button.classList.remove("is-dragging");
    };
    button.addEventListener("pointerup", end, { signal: this.lifetime.signal });
    button.addEventListener("pointercancel", end, {
      signal: this.lifetime.signal,
    });
    button.addEventListener("lostpointercapture", end, {
      signal: this.lifetime.signal,
    });
    button.addEventListener(
      "keydown",
      (event) => {
        if (
          !event.altKey ||
          !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
            event.key,
          )
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        const rect = button.getBoundingClientRect();
        this.move(
          rect.left +
            (event.key === "ArrowLeft"
              ? -16
              : event.key === "ArrowRight"
                ? 16
                : 0),
          rect.top +
            (event.key === "ArrowUp"
              ? -16
              : event.key === "ArrowDown"
                ? 16
                : 0),
        );
        this.save();
      },
      { signal: this.lifetime.signal },
    );
    window.addEventListener("resize", this.layout, {
      signal: this.lifetime.signal,
    });
    this.layout();
  }
  private bounds() {
    return {
      x: Math.max(0, innerWidth - (this.button.offsetWidth || 52) - 32),
      y: Math.max(0, innerHeight - (this.button.offsetHeight || 52) - 32),
    };
  }
  private move(left: number, top: number) {
    const range = this.bounds(),
      x = Math.max(16, Math.min(16 + range.x, left)),
      y = Math.max(16, Math.min(16 + range.y, top));
    this.ratios = {
      x: range.x ? (x - 16) / range.x : 0,
      y: range.y ? (y - 16) / range.y : 1,
    };
    // CSS also clamps immediately during a viewport resize, before resize events run.
    this.button.style.left = `clamp(16px, ${Math.round(x)}px, calc(100vw - ${(this.button.offsetWidth || 52) + 16}px))`;
    this.button.style.top = `clamp(16px, ${Math.round(y)}px, calc(100dvh - ${(this.button.offsetHeight || 52) + 16}px))`;
  }
  private layout = () => {
    const range = this.bounds();
    const ratios = this.ratios ?? { x: 0, y: 1 };
    this.move(16 + ratios.x * range.x, 16 + ratios.y * range.y);
  };
  private save() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.ratios));
    } catch {
      /* Keep the in-session position if storage is unavailable. */
    }
  }
  destroy() {
    this.lifetime.abort();
  }
}
