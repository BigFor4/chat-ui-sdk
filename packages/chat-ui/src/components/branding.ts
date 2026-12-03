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
export function validateAppearance(appearance: AppearanceConfig = {}): void {
  for (const colors of [appearance.colors, appearance.light, appearance.dark])
    for (const [key, value] of Object.entries(colors ?? {}))
      if (!(key in colorProperties) || !CSS.supports("color", value))
        throw new Error(`Invalid color token: ${key}`);
  for (const [property, value] of [
    ["font-family", appearance.fontFamily],
    ["border-radius", appearance.borderRadius],
    ["width", appearance.sidebarWidth],
  ])
    if (value !== undefined && !CSS.supports(property!, value))
      throw new Error(`Invalid appearance value: ${property}`);
}
export function applyAppearance(
  shell: HTMLElement,
  appearance: AppearanceConfig = {},
): void {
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
    shell.style.setProperty("--chat-text", colors.primary);
    const surface =
      colors.background ??
      (shell.dataset.theme === "dark" ? "#191b23" : "#ffffff");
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
