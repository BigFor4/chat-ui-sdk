import l0 from "./locales/en.json";
import l1 from "./locales/zh-CN.json";
import l2 from "./locales/es.json";
import l3 from "./locales/hi.json";
import l4 from "./locales/ar.json";
import l5 from "./locales/fr.json";
import l6 from "./locales/bn.json";
import l7 from "./locales/pt.json";
import l8 from "./locales/ru.json";
import l9 from "./locales/ur.json";
import l10 from "./locales/id.json";
import l11 from "./locales/de.json";
import l12 from "./locales/ja.json";
import l13 from "./locales/ha.json";
import l14 from "./locales/tr.json";
import l15 from "./locales/ko.json";
import l16 from "./locales/it.json";
import l17 from "./locales/fa.json";
import l18 from "./locales/th.json";
import l19 from "./locales/vi.json";
export const languages = [
  { code: "en", name: "English", nativeName: "English" },
  { code: "zh-CN", name: "Chinese", nativeName: "简体中文" },
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "ar", name: "Arabic", nativeName: "العربية" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
  { code: "ru", name: "Russian", nativeName: "Русский" },
  { code: "ur", name: "Urdu", nativeName: "اردو" },
  { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "ha", name: "Hausa", nativeName: "Hausa" },
  { code: "tr", name: "Turkish", nativeName: "Türkçe" },
  { code: "ko", name: "Korean", nativeName: "한국어" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "fa", name: "Persian", nativeName: "فارسی" },
  { code: "th", name: "Thai", nativeName: "ไทย" },
  { code: "vi", name: "Vietnamese", nativeName: "Tiếng Việt" },
] as const;
export type LanguageCode = (typeof languages)[number]["code"];
export type TranslationKey =
  | "searchConversations"
  | "noConversations"
  | "cancel"
  | "save"
  | "confirm"
  | "confirmDelete"
  | "newConversation"
  | "conversations"
  | "toggleHistory"
  | "toggleTheme"
  | "workspace"
  | "messages"
  | "placeholder"
  | "message"
  | "attachFiles"
  | "sendMessage"
  | "stopGeneration"
  | "toolbarHint"
  | "footer"
  | "emptyTitle"
  | "emptyDescription"
  | "emptyTag"
  | "rename"
  | "delete"
  | "conversationTitle"
  | "loadMore"
  | "loadEarlier"
  | "loadingHistory"
  | "preview"
  | "retryUpload"
  | "remove"
  | "readyUpload"
  | "assistant"
  | "you"
  | "system"
  | "copyCode"
  | "copyMessage"
  | "retryMessage"
  | "generating"
  | "pending"
  | "streaming"
  | "completed"
  | "failed"
  | "cancelled"
  | "connecting"
  | "connected"
  | "disconnected"
  | "download"
  | "closePreview"
  | "loadingPreview"
  | "unsupportedPreview"
  | "worksheet"
  | "readingWorksheet"
  | "sheetSummary"
  | "textTruncated"
  | "imageError"
  | "mediaError"
  | "previewError"
  | "previewLimit"
  | "fileUnavailable"
  | "fileTooLarge"
  | "emptyFile"
  | "pdfPage"
  | "previousPage"
  | "nextPage"
  | "zoomIn"
  | "zoomOut"
  | "pdfAccessible"
  | "clipboardDenied"
  | "file"
  | "sidebarFooter"
  | "uploadTooLarge"
  | "unsupportedType"
  | "uploadRequired"
  | "uploadFailed"
  | "historyFailed"
  | "unknownError"
  | "titleSaveFailed"
  | "titleRequired"
  | "networkError"
  | "sheetError"
  | "canvasError";
export type Messages = Record<TranslationKey, string>;
export type TranslationOverrides = Partial<
  Record<LanguageCode, Partial<Messages>>
>;
export type Translate = (
  key: TranslationKey,
  params?: Record<string, string | number>,
) => string;
export const catalogs: Record<LanguageCode, Messages> = {
  en: l0,
  "zh-CN": l1,
  es: l2,
  hi: l3,
  ar: l4,
  fr: l5,
  bn: l6,
  pt: l7,
  ru: l8,
  ur: l9,
  id: l10,
  de: l11,
  ja: l12,
  ha: l13,
  tr: l14,
  ko: l15,
  it: l16,
  fa: l17,
  th: l18,
  vi: l19,
};
export function isLanguageCode(value: unknown): value is LanguageCode {
  return languages.some((language) => language.code === value);
}
export function createTranslator(
  language: LanguageCode = "en",
  overrides: TranslationOverrides = {},
): Translate {
  return (key, params = {}) =>
    (
      overrides[language]?.[key] ??
      catalogs[language]?.[key] ??
      catalogs.en[key]
    ).replace(/\{(\w+)\}/g, (token, key: string) =>
      String(params[key] ?? token),
    );
}
export const languageDirection = (language: LanguageCode): "rtl" | "ltr" =>
  ["ar", "ur", "fa"].includes(language) ? "rtl" : "ltr";

/** Translate SDK-owned failures; backend-supplied diagnostic text remains unchanged. */
export function translateError(message: string, t: Translate): string {
  if (message === catalogs.en.clipboardDenied) return t("clipboardDenied");
  const known: Record<string, TranslationKey> = {
    "A host upload callback is required": "uploadRequired",
    "Upload failed": "uploadFailed",
    "History failed": "historyFailed",
    "Unknown error": "unknownError",
    "Title is required": "titleRequired",
    "Cannot read worksheet": "sheetError",
    "Canvas unavailable": "canvasError",
  };
  if (known[message]) return t(known[message]);
  let match = message.match(/^File exceeds (\d+) bytes: (.*)$/);
  if (match) return t("uploadTooLarge", { size: match[1], name: match[2] });
  match = message.match(/^Unsupported file type: (.*)$/);
  if (match) return t("unsupportedType", { type: match[1] });
  match = message.match(/^Unable to save conversation title: (.*)$/);
  if (match) return t("titleSaveFailed", { error: match[1] });
  match = message.match(/^HTTP (\d+)$/);
  if (match) return t("networkError", { status: match[1] });
  return message;
}
