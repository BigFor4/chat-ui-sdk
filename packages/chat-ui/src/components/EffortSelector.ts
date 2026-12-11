import type { ModelEffort } from "../types";
import { openAnchoredPopover } from "./dom";

const levels = [
  {
    value: "low",
    title: "Low",
    description: "Quick answers, lighter reasoning",
  },
  {
    value: "medium",
    title: "Medium",
    description: "A balance of speed and depth",
  },
  {
    value: "high",
    title: "High",
    description: "More depth for complex questions",
  },
] as const;

export function effortSelector(change: (value: ModelEffort) => void) {
  let value: ModelEffort = "low";
  const element = document.createElement("div");
  element.className = "chat-effort";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "chat-effort-trigger";
  trigger.setAttribute("aria-label", "Model effort");
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  const icon = document.createElement("span");
  icon.className = "chat-effort-icon";
  icon.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i++) icon.append(document.createElement("i"));
  const text = document.createElement("span");
  const chevron = document.createElement("span");
  chevron.className = "chat-effort-chevron";
  chevron.setAttribute("aria-hidden", "true");
  trigger.append(icon, text, chevron);
  const menu = document.createElement("div");
  menu.className = "chat-effort-menu";
  trigger.popoverTargetElement = menu;
  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Reasoning effort");
  const heading = document.createElement("div");
  heading.className = "chat-effort-heading";
  heading.textContent = "Reasoning effort";
  menu.append(heading);
  const close = () => {
    if (menu.matches(":popover-open")) menu.hidePopover();
  };
  const options = levels.map((level) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "chat-effort-option";
    option.setAttribute("role", "menuitemradio");
    option.setAttribute("aria-label", level.title);
    const copy = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = level.title;
    const description = document.createElement("small");
    description.textContent = level.description;
    copy.append(title, description);
    const check = document.createElement("span");
    check.className = "chat-effort-check";
    check.textContent = "✓";
    check.setAttribute("aria-hidden", "true");
    option.append(copy, check);
    option.onclick = () => {
      setValue(level.value);
      change(level.value);
      close();
      trigger.focus();
    };
    menu.append(option);
    return option;
  });
  function setValue(next: ModelEffort) {
    value = next;
    trigger.dataset.effort = next;
    trigger.title = `Reasoning effort: ${next}`;
    text.textContent = levels.find((level) => level.value === next)!.title;
    options.forEach((option, index) => {
      const selected = levels[index].value === next;
      option.setAttribute("aria-checked", String(selected));
      option.tabIndex = selected ? 0 : -1;
    });
  }
  const open = () => {
    openAnchoredPopover(menu, trigger, 256);
    const rect = trigger.getBoundingClientRect();
    menu.style.left = `${Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, rect.right - menu.offsetWidth))}px`;
    trigger.setAttribute("aria-expanded", "true");
    options[levels.findIndex((level) => level.value === value)].focus();
  };
  trigger.onclick = (event) => {
    event.preventDefault();
    menu.matches(":popover-open") ? close() : open();
  };
  trigger.onkeydown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      open();
    }
  };
  menu.onkeydown = (event) => {
    const index = options.indexOf(
      (menu.getRootNode() as Document | ShadowRoot)
        .activeElement as HTMLButtonElement,
    );
    const direction =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (direction || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      options[
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? options.length - 1
            : (index + direction + options.length) % options.length
      ].focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      close();
      trigger.focus();
    }
  };
  menu.addEventListener("toggle", () =>
    trigger.setAttribute(
      "aria-expanded",
      String(menu.matches(":popover-open")),
    ),
  );
  element.append(trigger, menu);
  setValue(value);
  return { element, trigger, setValue, close };
}
