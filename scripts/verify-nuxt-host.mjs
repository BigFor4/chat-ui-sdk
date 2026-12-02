import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox"],
});
try {
  const results = [];
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1000 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:3100/chat-sdk", { timeout: 180000 });
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.waitFor({ timeout: 180000 });
    await input.fill("Esti-mate chat preview");
    await input.press("Enter");
    await page
      .getByText(
        "Try attaching a file, switching conversations, or changing the theme.",
      )
      .waitFor();
    await page
      .getByRole("navigation", { name: "Conversations" })
      .getByRole("button", { name: "Esti-mate chat preview", exact: true })
      .waitFor();
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-light.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-dark.png`,
      fullPage: true,
    });
    await page
      .locator("input[type=file]")
      .setInputFiles(
        ["sample.docx", "sample.xlsx", "sample.pdf"].map((name) =>
          resolve("tests/fixtures", name),
        ),
      );
    for (const [name, expected] of [
      ["sample.docx", "Esti-mate document preview"],
      ["sample.xlsx", "Cable"],
    ]) {
      await page
        .getByRole("button", { name: `Preview ${name}`, exact: true })
        .click();
      await page
        .getByRole("dialog")
        .getByText(expected, { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "Close preview", exact: true })
        .click();
    }
    await page
      .getByRole("button", { name: "Preview sample.pdf", exact: true })
      .click();
    await page
      .getByRole("img", { name: /PDF page 1: Esti-mate PDF preview/ })
      .waitFor();
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-pdf.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Close preview", exact: true })
      .click();
    if (errors.length) throw new Error(errors.join("\n"));
    results.push({
      viewport: mobile ? "390x844" : "1440x1000",
      route: "/chat-sdk",
      nativeShadow: true,
      sendStreaming: true,
      docxXlsxPdfModal: true,
      pageErrors: errors,
    });
    await page.close();
    console.log(`Nuxt 2 / Vue 2 ${mobile ? "mobile" : "desktop"} passed`);
  }
  writeFileSync("artifacts/nuxt2-host.json", JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
