import { describe, it, expect } from "vitest";
import {
  languages,
  catalogs,
  createTranslator,
  languageDirection,
  isLanguageCode,
} from "../../packages/chat-ui/src/i18n";
describe("project-local translations", () => {
  it("includes all 20 requested languages with complete keys and matching placeholders", () => {
    expect(languages.map((item) => item.code)).toEqual([
      "en",
      "zh-CN",
      "es",
      "hi",
      "ar",
      "fr",
      "bn",
      "pt",
      "ru",
      "ur",
      "id",
      "de",
      "ja",
      "ha",
      "tr",
      "ko",
      "it",
      "fa",
      "th",
      "vi",
    ]);
    for (const { code } of languages) {
      expect(Object.keys(catalogs[code]).sort()).toEqual(
        Object.keys(catalogs.en).sort(),
      );
      for (const key of Object.keys(
        catalogs.en,
      ) as (keyof typeof catalogs.en)[]) {
        expect(catalogs[code][key].trim()).not.toBe("");
        expect((catalogs[code][key].match(/\{\w+\}/g) ?? []).sort()).toEqual(
          (catalogs.en[key].match(/\{\w+\}/g) ?? []).sort(),
        );
      }
    }
  });
  it("supports safe interpolation, per-project overrides and English fallback", () => {
    const a = createTranslator("vi", {
        vi: { sendMessage: "Gửi cho dự án A" },
      }),
      b = createTranslator("vi");
    expect(a("sendMessage")).toBe("Gửi cho dự án A");
    expect(b("sendMessage")).toBe("Gửi tin nhắn");
    expect(a("preview", { name: "<script>test</script>" })).toBe(
      "Xem trước <script>test</script>",
    );
    expect(createTranslator("en")("pdfPage", { page: 2, total: 5 })).toBe(
      "Page 2 of 5",
    );
  });
  it("sets RTL only for Arabic, Urdu and Persian", () => {
    for (const { code } of languages)
      expect(languageDirection(code)).toBe(
        ["ar", "ur", "fa"].includes(code) ? "rtl" : "ltr",
      );
    expect(isLanguageCode("zh-CN")).toBe(true);
    expect(isLanguageCode("unknown")).toBe(false);
  });
});
