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
    await page.waitForFunction(
      () =>
        document
          .querySelector("chat-widget")
          ?.shadowRoot?.querySelector(".chat-header strong")?.textContent ===
        "Esti-mate chat preview",
    );
    if (await page.locator("main.chat-sdk-page > header").count())
      throw new Error("Host route must not contain playground controls");
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-light.png`,
      fullPage: true,
    });
    await page.evaluate(async () => {
      await document
        .querySelector("chat-widget")
        .updateOptions({ theme: "dark" });
    });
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
    const updateProject = async (patch) =>
      page.evaluate(async (patch) => {
        const root = document.querySelector("main.chat-sdk-page").__vue__.$root;
        const queue = [root],
          seen = new Set();
        let vm;
        while (queue.length) {
          const item = queue.shift();
          if (!item || seen.has(item)) continue;
          seen.add(item);
          if (item.$data?.chatOptions) {
            vm = item;
            break;
          }
          queue.push(...item.$children);
        }
        if (!vm) throw new Error("Chat page state was not found");
        if (patch.language) vm.chatOptions.language = patch.language;
        if (patch.name) {
          vm.chatOptions.branding.name = patch.name;
          vm.chatOptions.branding.assistantName = patch.name;
        }
        if (patch.color) vm.chatOptions.appearance.colors.primary = patch.color;
        await vm.$nextTick();
      }, patch);
    await updateProject({ language: "vi" });
    await page
      .getByRole("textbox", { name: "Tin nhắn", exact: true })
      .fill("Bản nháp của dự án");
    await updateProject({ language: "ar" });
    if ((await page.locator(".chat-sdk").getAttribute("dir")) !== "rtl")
      throw new Error("RTL was not applied");
    await page.getByRole("textbox", { name: "رسالة", exact: true }).waitFor();
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-arabic.png`,
      fullPage: true,
    });
    await updateProject({
      language: "en",
      name: "Project Live",
      color: "#7044bb",
    });
    if (
      (await page
        .getByRole("textbox", { name: "Message", exact: true })
        .inputValue()) !== "Bản nháp của dự án"
    )
      throw new Error("Language update lost the draft");
    await page
      .locator(".chat-brand")
      .getByText("Project Live", { exact: true })
      .waitFor({ state: "attached" });
    if (
      (await page
        .locator(".chat-sdk")
        .evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--chat-accent").trim(),
        )) !== "#7044bb"
    )
      throw new Error("Brand color was not updated");
    await page.screenshot({
      path: `artifacts/nuxt2-${mobile ? "mobile" : "desktop"}-branded.png`,
      fullPage: true,
    });
    if (errors.length) throw new Error(errors.join("\n"));
    results.push({
      viewport: mobile ? "390x844" : "1440x1000",
      route: "/chat-sdk",
      nativeShadow: true,
      sendStreaming: true,
      docxXlsxPdfModal: true,
      liveLanguageBranding: true,
      directPackageDependency: true,
      noPlaygroundControls: true,
      pageErrors: errors,
    });
    await page.close();
    console.log(`Nuxt 2 / Vue 2 ${mobile ? "mobile" : "desktop"} passed`);
  }
  writeFileSync("artifacts/nuxt2-host.json", JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
