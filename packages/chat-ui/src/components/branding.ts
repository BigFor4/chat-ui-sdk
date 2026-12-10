import type { AppearanceConfig, BrandingConfig } from "../types";
import { element, safeUrl } from "./dom";
const colorProperties = {
  buttonText: "--chat-button-text",
  background: "--chat-bg",
  surface: "--chat-surface",
  text: "--chat-text",
  muted: "--chat-muted",
  border: "--chat-border",
  primary: "--chat-accent",
  primarySoft: "--chat-accent-soft",
  error: "--chat-error",
} as const;
const chromeProperties = {
  background: "--chat-chrome-bg",
  text: "--chat-chrome-text",
  muted: "--chat-chrome-muted",
  border: "--chat-chrome-border",
  activeBackground: "--chat-chrome-active-bg",
  activeText: "--chat-chrome-active-text",
} as const;
export function validateAppearance(appearance: AppearanceConfig = {}): void {
  for (const colors of [appearance.colors, appearance.light, appearance.dark])
    for (const [key, value] of Object.entries(colors ?? {}))
      if (!(key in colorProperties) || !CSS.supports("color", value))
        throw new Error(`Invalid color token: ${key}`);
  for (const [key, value] of Object.entries(appearance.chrome ?? {}))
    if (!(key in chromeProperties) || !CSS.supports("color", value))
      throw new Error(`Invalid chrome color: ${key}`);
  for (const [property, value] of [
    ["font-family", appearance.fontFamily],
    ["border-radius", appearance.borderRadius],
    ["width", appearance.sidebarWidth],
    ["height", appearance.headerHeight],
  ])
    if (value !== undefined && !CSS.supports(property!, value))
      throw new Error(`Invalid appearance value: ${property}`);
}
export function applyAppearance(
  shell: HTMLElement,
  appearance: AppearanceConfig = {},
): void {
  shell.classList.toggle("chat-borderless", !!appearance.borderless);
  if (appearance.headerHeight)
    shell.style.setProperty("--chat-header-height", appearance.headerHeight);
  else shell.style.removeProperty("--chat-header-height");
  shell.dataset.chrome = String(!!appearance.chrome);
  for (const property of Object.values(chromeProperties))
    shell.style.removeProperty(property);
  if (appearance.chrome) {
    const chrome = {
      muted: "#cbd5e0",
      border: "#4a5568",
      activeBackground: "#dbe120",
      activeText: "#313b47",
      ...appearance.chrome,
    };
    for (const [key, value] of Object.entries(chrome))
      shell.style.setProperty(
        chromeProperties[key as keyof typeof chromeProperties],
        value,
      );
  }
  for (const property of Object.values(colorProperties))
    shell.style.removeProperty(property);
  const colors = {
    ...appearance.colors,
    ...(shell.dataset.theme === "dark" ? appearance.dark : appearance.light),
  };
  for (const [key, value] of Object.entries(colors))
    if (value)
      shell.style.setProperty(
        colorProperties[key as keyof typeof colorProperties],
        value,
      );
  if (colors.primary) {
    if (!colors.text) shell.style.setProperty("--chat-text", colors.primary);
    const surface =
      colors.background ??
      (shell.dataset.theme === "dark" ? "#191b23" : "#ffffff");
    if (!colors.muted)
      shell.style.setProperty(
        "--chat-muted",
        `color-mix(in srgb, ${colors.primary} 58%, ${surface})`,
      );
  }
  if (appearance.fontFamily) shell.style.fontFamily = appearance.fontFamily;
  if (appearance.borderRadius)
    shell.style.borderRadius = appearance.borderRadius;
  if (appearance.sidebarWidth)
    shell.style.setProperty("--chat-sidebar-width", appearance.sidebarWidth);
}
export function validateBranding(branding: BrandingConfig = {}): void {
  for (const url of [branding.logoUrl, branding.assistantAvatarUrl])
    if (url && !safeUrl(url, true))
      throw new Error("Logo URL must be http(s) or a relative asset path");
}
export function brandMark(
  branding: BrandingConfig = {},
  className = "chat-brand-logo",
): HTMLElement {
  const url = safeUrl(branding.logoUrl, true);
  if (!url) return element("span", className, "✳");
  const img = element("img", className);
  img.src = url;
  img.alt = branding.logoAlt ?? branding.name ?? "";
  img.referrerPolicy = "no-referrer";
  img.onerror = () => img.replaceWith(element("span", className, "✳"));
  return img;
}
