import { test, expect } from "@playwright/test";
import type { ChatWidgetElementApi } from "../../packages/chat-ui/src/web-component/ChatWidgetElement";
for (const mobile of [false, true])
  test(`project identity updates live ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    await page.route("https://brand.test/logo.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="16" fill="#127653"/><path d="M15 20h34v24H30l-9 7v-7h-6z" fill="white"/></svg>',
      }),
    );
    await page.goto("/tests/fixtures/vanilla.html");
    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Draft for this project");
    await page.evaluate(async () => {
      await (
        document.querySelector("chat-widget") as ChatWidgetElementApi
      ).updateOptions({
        branding: {
          name: "Project Green",
          logoUrl: "https://brand.test/logo.svg",
          logoAlt: "Project Green logo",
          assistantName: "Green helper",
          welcomeTitle: "Welcome to Project Green",
          welcomeDescription: "Your project workspace",
          footerText: "Project Green support",
        },
        appearance: {
          colors: { primary: "#127653", primarySoft: "#e7f5ed" },
          dark: { primary: "#89dfb4", background: "#13221a" },
          borderRadius: "24px",
          sidebarWidth: "270px",
          fontFamily: "Arial, sans-serif",
        },
      });
    });
    await expect(page.locator(".chat-brand")).toContainText("Project Green");
    await expect(
      page.getByRole("heading", { name: "Welcome to Project Green" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toHaveValue("Draft for this project");
    expect(
      await page
        .locator(".chat-sdk")
        .evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--chat-accent").trim(),
        ),
    ).toBe("#127653");
    await page.screenshot({
      path: `artifacts/branding-green-${mobile ? "mobile" : "desktop"}.png`,
    });
    await page.evaluate(async () => {
      await (
        document.querySelector("chat-widget") as ChatWidgetElementApi
      ).updateOptions({ theme: "dark" });
    });
    expect(
      await page
        .locator(".chat-sdk")
        .evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--chat-accent").trim(),
        ),
    ).toBe("#89dfb4");
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .press("Enter");
    await expect(
      page.locator(".chat-message--assistant .chat-message-meta"),
    ).toContainText("Green helper");
    await page.evaluate(async () => {
      await (
        document.querySelector("chat-widget") as ChatWidgetElementApi
      ).updateOptions({
        branding: {
          name: "Project Purple",
          assistantName: "Purple helper",
          showFooter: false,
        },
        appearance: { colors: { primary: "#a58aff" } },
        language: "vi",
      });
    });
    await expect(page.locator(".chat-brand")).toContainText("Project Purple");
    await expect(
      page.locator(".chat-message--assistant .chat-message-meta"),
    ).toContainText("Purple helper");
    await expect(page.locator(".chat-footer")).toBeHidden();
    await expect(page.locator(".chat-message--user")).toContainText(
      "Draft for this project",
    );
    await page.screenshot({
      path: `artifacts/branding-purple-${mobile ? "mobile" : "desktop"}.png`,
    });
    const invalid = await page.evaluate(async () => {
      try {
        await (
          document.querySelector("chat-widget") as ChatWidgetElementApi
        ).updateOptions({ branding: { logoUrl: "javascript:alert(1)" } });
        return false;
      } catch {
        return true;
      }
    });
    expect(invalid).toBe(true);
    await expect(page.locator(".chat-brand")).toContainText("Project Purple");
  });
