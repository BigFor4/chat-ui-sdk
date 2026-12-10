import type { ChatData } from "../types";
import { element, button, openAnchoredPopover } from "./dom";
/** Shared quota display for full chat and assistant drawer. Enforcement stays on the server. */
function renderUsageDetails(host: HTMLElement, usage?: ChatData["usage"]) {
  host.replaceChildren();
  host.hidden = !usage?.window;
  const window = usage?.window;
  if (!window) return;
  host.className = "chat-usage";
  host.setAttribute("aria-label", "AI token allowance");
  const top = element("div", "chat-usage-heading");
  top.append(
    element(
      "strong",
      "",
      `${window.remainingTokens.toLocaleString()} tokens left`,
    ),
    element(
      "span",
      "",
      `${window.hours}-hour limit · ${window.limit ? Math.round((window.remainingTokens / window.limit) * 100) : 0}% left`,
    ),
  );
  const meter = element("progress");
  meter.max = Math.max(1, window.limit);
  meter.value = Math.min(window.limit, window.usedTokens);
  meter.setAttribute("aria-label", "Tokens used");
  const reset = window.resetsAt
    ? `Resets ${new Date(window.resetsAt).toLocaleString()}`
    : "Window starts with your first message";
  host.append(
    top,
    meter,
    element(
      "div",
      "chat-usage-detail",
      `${window.usedTokens.toLocaleString()} / ${window.limit.toLocaleString()} used · ${reset}`,
    ),
  );
  if (usage?.policy && usage.user)
    host.append(
      element(
        "div",
        "chat-usage-detail",
        `Monthly: ${Math.max(0, usage.policy.monthlyTokens - usage.user.tokens).toLocaleString()} / ${usage.policy.monthlyTokens.toLocaleString()} tokens left`,
      ),
    );
  if (usage?.messages)
    host.append(
      element(
        "div",
        "chat-usage-detail",
        `Messages: ${Math.max(0, usage.messages.limit - usage.messages.used)} / ${usage.messages.limit} left · resets ${new Date(usage.messages.resetsAt).toLocaleTimeString()}`,
      ),
    );
  if (usage?.policy?.monthlyUsd != null && usage.company)
    host.append(
      element(
        "div",
        "chat-usage-detail",
        `Company budget: $${Math.max(0, usage.policy.monthlyUsd - usage.company.usd).toFixed(2)} left this month`,
      ),
    );
  if (usage?.alert)
    host.append(
      element(
        "div",
        "chat-usage-warning",
        `${usage.alert}% of an AI budget has been used.`,
      ),
    );
}

/** Each arc represents one independently enforced allowance. */
export function usageSegments(usage?: ChatData["usage"]) {
  const quotas: { name: string; used: number; limit: number }[] = [];
  if (usage?.window)
    quotas.push({
      name: `${usage.window.hours}-hour tokens`,
      used: usage.window.usedTokens,
      limit: usage.window.limit,
    });
  if (usage?.policy && usage.user)
    quotas.push({
      name: "Monthly tokens",
      used: usage.user.tokens,
      limit: usage.policy.monthlyTokens,
    });
  if (usage?.messages)
    quotas.push({
      name: "Hourly messages",
      used: usage.messages.used,
      limit: usage.messages.limit,
    });
  if (usage?.policy?.monthlyUsd != null && usage.company)
    quotas.push({
      name: "Company budget",
      used: usage.company.usd,
      limit: usage.policy.monthlyUsd,
    });
  return quotas.map((quota) => {
    const remaining =
      quota.limit > 0
        ? Math.max(0, Math.min(1, 1 - quota.used / quota.limit))
        : 0;
    return {
      name: quota.name,
      remaining,
      level:
        remaining <= 0.2 ? "critical" : remaining <= 0.5 ? "warning" : "normal",
    };
  });
}
function updateUsageIcon(toggle: HTMLButtonElement, usage?: ChatData["usage"]) {
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("width", "22");
  icon.setAttribute("height", "22");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("chat-usage-icon");
  const segments = usageSegments(usage);
  const span = 100 / Math.max(1, segments.length);
  const gap = segments.length > 1 ? 5 : 0;
  for (const [index, segment] of segments.entries()) {
    const arc = document.createElementNS(ns, "circle");
    arc.setAttribute("cx", "12");
    arc.setAttribute("cy", "12");
    arc.setAttribute("r", "8");
    arc.setAttribute("fill", "none");
    arc.setAttribute("stroke", "currentColor");
    arc.setAttribute("stroke-width", "2.5");
    arc.setAttribute("pathLength", "100");
    const length = (span - gap) * segment.remaining;
    arc.setAttribute("stroke-dasharray", `${length} ${100 - length}`);
    arc.setAttribute("stroke-dashoffset", String(-index * span));
    arc.setAttribute("transform", "rotate(-90 12 12)");
    arc.dataset.quota = segment.name;
    arc.dataset.level = segment.level;
    arc.dataset.remaining = String(segment.remaining);
    icon.append(arc);
  }
  toggle.title =
    segments
      .map(
        (segment) =>
          `${segment.name}: ${Math.round(segment.remaining * 100)}% left`,
      )
      .join("\n") || "AI usage";
  toggle.replaceChildren(icon);
}

const controls = new WeakMap<
  HTMLElement,
  { button: HTMLButtonElement; popup: HTMLDivElement }
>();
export function renderUsageMeter(
  host: HTMLElement,
  usage?: ChatData["usage"],
  onOpen?: () => void,
) {
  host.hidden = !usage?.window;
  host.className = "chat-usage-control";
  let control = controls.get(host);
  if (!control) {
    const popup = element("div", "chat-usage-popover");
    popup.popover = "auto";
    popup.id = "ai-usage-" + crypto.randomUUID();
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "AI usage");
    const toggle = button(
      "AI usage",
      () => {
        if (popup.matches(":popover-open")) popup.hidePopover();
        else {
          openAnchoredPopover(popup, toggle, 320);
          onOpen?.();
        }
      },
      "◔",
    );
    toggle.classList.add("chat-usage-toggle");
    toggle.setAttribute("aria-controls", popup.id);
    toggle.setAttribute("aria-expanded", "false");
    popup.addEventListener("toggle", () =>
      toggle.setAttribute(
        "aria-expanded",
        String(popup.matches(":popover-open")),
      ),
    );
    host.append(toggle, popup);
    control = { button: toggle, popup };
    controls.set(host, control);
  }
  updateUsageIcon(control.button, usage);
  renderUsageDetails(control.popup, usage);
  control.popup.className = "chat-usage-popover";
  if (control.popup.matches(":popover-open"))
    openAnchoredPopover(control.popup, control.button, 320);
}
