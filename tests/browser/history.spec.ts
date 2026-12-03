import { test, expect } from "@playwright/test";
import type { ChatWidgetElementApi } from "../../packages/chat-ui/src/web-component/ChatWidgetElement";
for (const mobile of [false, true])
  test(`sidebar search, collapse, lazy history and modal ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    page.on("dialog", () => {
      throw new Error("Browser prompts must not be used");
    });
    await page.goto("/tests/fixtures/vanilla.html");
    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeEnabled();
    const toggle = page.getByRole("button", {
      name: "Toggle history",
      exact: true,
    });
    await expect(toggle).toHaveAttribute(
      "aria-expanded",
      mobile ? "false" : "true",
    );
    if (mobile) await toggle.click();
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .first()
      .click();
    await expect(page.locator(".chat-history-row")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (!mobile) await toggle.click();
    await expect(page.locator(".chat-sidebar")).toHaveCSS(
      "width",
      mobile ? "54px" : "64px",
    );
    await expect(page.locator(".chat-history")).toBeHidden();
    await page
      .getByRole("button", { name: "Search conversations", exact: true })
      .click();
    const long =
      "A very long conversation title that must be truncated with an ellipsis in the sidebar";
    await page.evaluate(async (title) => {
      const widget = document.querySelector(
        "chat-widget",
      ) as ChatWidgetElementApi;
      await widget.updateOptions({
        optimistic: false,
        data: {
          conversations: [
            { id: "a", title, messageCount: 1 },
            { id: "b", title: "Budget planning", messageCount: 1 },
          ],
          activeConversationId: "a",
          messages: [],
        },
        actions: {
          createConversation: async (title) => {
            widget.data = {
              conversations: [{ id: "new", title, messageCount: 0 }],
              activeConversationId: "new",
              messages: [],
            };
            return { id: "new", title };
          },
          renameConversation: async (id, title) => {
            const current = widget.data ?? {};
            widget.data = {
              ...current,
              conversations: current.conversations?.map((conversation) =>
                conversation.id === id
                  ? { ...conversation, title }
                  : conversation,
              ),
            };
          },
          selectConversation: async (cid) => {
            await new Promise((r) => setTimeout(r, 500));
            return [
              {
                id: cid,
                conversationId: cid,
                role: "assistant",
                content: `Loaded ${cid}`,
                status: "completed",
                createdAt: "",
                attachments: [],
              },
            ];
          },
        },
      });
    }, long);
    const longButton = page
      .getByRole("navigation")
      .getByRole("button", { name: long, exact: true });
    expect(
      await longButton.evaluate((el) => el.scrollWidth > el.clientWidth),
    ).toBe(true);
    await expect(longButton).toHaveCSS("text-overflow", "ellipsis");
    await expect(longButton).toHaveAttribute("title", long);
    const search = page.getByRole("searchbox", {
      name: "Search conversations",
    });
    await search.fill("budget");
    await expect(page.locator(".chat-history-row")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Budget planning", exact: true })
      .click();
    await expect(page.locator(".chat-history-loading")).toBeVisible();
    await expect(page.getByRole("log")).toContainText("Loaded b");
    if (mobile) await toggle.click();
    await search.fill("");
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .click();
    if (mobile) await toggle.click();
    await expect(page.locator(".chat-history-row")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: /Rename New conversation/ }).click();
    const dialog = page.getByRole("dialog", {
      name: "Conversation title",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await page.screenshot({
      path: `artifacts/new-conversation-modal-${mobile ? "mobile" : "desktop"}.png`,
    });
    await dialog.getByRole("textbox").fill("Project estimate");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.screenshot({
      path: `artifacts/history-${mobile ? "mobile" : "desktop"}.png`,
    });
  });
test("playground uploads logo and updates all interface colors live", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Data source", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Toggle theme" })).toHaveCount(
    0,
  );
  await page.getByText("Project appearance", { exact: true }).click();
  await page.getByLabel("Upload logo", { exact: true }).setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator(".chat-brand-logo")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await page
    .getByRole("textbox", { name: "Chat background code", exact: true })
    .fill("#19212e");
  await page
    .getByRole("textbox", { name: "Sidebar / cards code", exact: true })
    .fill("#223149");
  await page
    .getByRole("textbox", { name: "Text color code", exact: true })
    .fill("#16a085");
  await page
    .getByRole("textbox", { name: "Border color code", exact: true })
    .fill("#d5deea");
  await page
    .getByRole("textbox", { name: "Text color code", exact: true })
    .fill("#16a085");
  await expect(page.locator(".chat-sdk")).toHaveCSS(
    "background-color",
    "rgb(25, 33, 46)",
  );
  await expect(page.locator(".chat-sidebar")).toHaveCSS(
    "background-color",
    "rgb(34, 49, 73)",
  );
  await expect(page.locator(".chat-send")).toHaveCSS(
    "color",
    "rgb(22, 160, 133)",
  );
  await expect(page.locator(".chat-send")).toHaveCSS(
    "border-color",
    "rgb(213, 222, 234)",
  );
  await expect(page.locator(".chat-history-toggle")).toHaveCSS(
    "color",
    "rgb(22, 160, 133)",
  );
  await expect(page.locator(".chat-history-toggle")).toHaveCSS(
    "border-color",
    "rgb(213, 222, 234)",
  );
  const uploadButton = page.locator(".chat-toolbar > .chat-button").first();
  await expect(uploadButton).toHaveCSS("color", "rgb(22, 160, 133)");
  await expect(uploadButton).toHaveCSS("border-color", "rgb(213, 222, 234)");
  await expect(page.locator(".chat-new-conversation")).toHaveCSS(
    "border-color",
    "rgb(213, 222, 234)",
  );
  await expect(page.locator(".chat-sdk")).toHaveCSS(
    "color",
    "rgb(22, 160, 133)",
  );
  await expect(page.locator(".chat-sdk")).toHaveCSS(
    "border-color",
    "rgb(213, 222, 234)",
  );
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeEnabled();
  await page.screenshot({ path: "artifacts/playground-appearance.png" });
});
