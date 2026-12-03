import type { WidgetOptions, BrandingConfig, AppearanceConfig } from "../types";
import { assertDataOnly } from "../core/dataOnly";
import { isLanguageCode, type LanguageCode } from "../i18n";
import { mountChatWidget, type WidgetHandle } from "../components/ChatView";
export interface ChatWidgetElementApi extends HTMLElement {
  options: WidgetOptions | undefined;
  language: LanguageCode;
  branding: BrandingConfig | undefined;
  appearance: AppearanceConfig | undefined;
  data: import("../types").ChatData | undefined;
  actions: import("../types").ChatActions | undefined;
  updateOptions(patch: Partial<WidgetOptions>): Promise<void>;
}
declare global {
  interface HTMLElementTagNameMap {
    "chat-widget": ChatWidgetElementApi;
  }
}
/** Import is SSR-safe. Property and language attribute changes update the mounted widget. */
export function registerChatWidget(tag = "chat-widget"): void {
  if (typeof customElements === "undefined" || customElements.get(tag)) return;
  class ChatWidgetElement extends HTMLElement {
    static observedAttributes = ["language"];
    private settings?: WidgetOptions;
    private pending: Partial<WidgetOptions> = {};
    private handle?: WidgetHandle;
    private report = (error: unknown) => {
      this.dispatchEvent(new CustomEvent("chat-error", { detail: error }));
    };
    set options(value: WidgetOptions | Partial<WidgetOptions>) {
      void this.updateOptions(value).catch(this.report);
    }
    get options(): WidgetOptions | undefined {
      return this.settings;
    }
    set language(value: LanguageCode) {
      if (!isLanguageCode(value)) throw new Error("Unsupported language code");
      void this.updateOptions({ language: value }).catch(this.report);
    }
    get language(): LanguageCode {
      return this.settings?.language ?? this.pending.language ?? "en";
    }
    set branding(value: BrandingConfig | undefined) {
      void this.updateOptions({ branding: value }).catch(this.report);
    }
    get branding(): BrandingConfig | undefined {
      return this.settings?.branding;
    }
    set appearance(value: AppearanceConfig | undefined) {
      void this.updateOptions({ appearance: value }).catch(this.report);
    }
    get appearance(): AppearanceConfig | undefined {
      return this.settings?.appearance;
    }
    set data(value: import("../types").ChatData | undefined) {
      void this.updateOptions({ data: value }).catch(this.report);
    }
    get data(): import("../types").ChatData | undefined {
      return this.settings?.data;
    }
    set actions(value: import("../types").ChatActions | undefined) {
      void this.updateOptions({ actions: value }).catch(this.report);
    }
    get actions(): import("../types").ChatActions | undefined {
      return this.settings?.actions;
    }
    attributeChangedCallback(
      _name: string,
      _old: string | null,
      value: string | null,
    ): void {
      if (value !== null && !isLanguageCode(value)) {
        this.report(new Error("Unsupported language code"));
        return;
      }
      this.language = value ?? "en";
    }
    async updateOptions(patch: Partial<WidgetOptions>): Promise<void> {
      if (patch.language !== undefined && !isLanguageCode(patch.language))
        throw new Error("Unsupported language code");
      assertDataOnly(patch);
      const previous = this.settings;
      this.pending = { ...this.pending, ...patch };
      const engine = patch.engine ?? previous?.engine;

      this.settings = { ...this.pending, engine };
      if (!this.isConnected) return;
      if (this.handle && previous?.engine === engine)
        await this.handle.updateOptions(patch);
      else this.mount();
    }
    connectedCallback(): void {
      this.mount();
    }
    disconnectedCallback(): void {
      this.handle?.destroy();
      this.handle = undefined;
    }
    private mount(): void {
      if (!this.settings) return;
      this.handle?.destroy();
      this.handle = mountChatWidget(this, this.settings);
    }
  }
  customElements.define(tag, ChatWidgetElement);
}
