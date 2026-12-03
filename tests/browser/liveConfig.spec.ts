import type { ChatMessage } from "../../packages/chat-ui/src/types";
import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { LanguageCode, Messages } from "../../packages/chat-ui/src/i18n";
const languages = readdirSync(resolve("packages/chat-ui/src/i18n/locales")).map(
  (file) => ({ code: file.replace(".json", "") as LanguageCode }),
);
const catalogs = Object.fromEntries(
  languages.map(({ code }) => [
    code,
    JSON.parse(
      readFileSync(
        resolve("packages/chat-ui/src/i18n/locales", `${code}.json`),
        "utf8",
      ),
    ),
  ]),
) as Record<LanguageCode, Messages>;
import type { ChatWidgetElementApi } from "../../packages/chat-ui/src/web-component/ChatWidgetElement";
import type {} from "../../packages/chat-ui/src/types";
test("20 live language keys, custom project labels, RTL and open preview without reload", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/vanilla.html");
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Draft stays unchanged");
  await page.locator(".chat-composer input[type=file]").setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("File content stays unchanged"),
  });
  await page.evaluate(() => Reflect.set(window, "liveMarker", "same-page"));
  for (const { code } of languages) {
    await page.evaluate((code) => {
      (document.querySelector("chat-widget") as ChatWidgetElementApi).language =
        code;
    }, code);
    await expect(page.locator(".chat-sdk")).toHaveAttribute("lang", code);
    await expect(
      page.getByRole("textbox", { name: catalogs[code].message, exact: true }),
    ).toHaveValue("Draft stays unchanged");
    await expect(
      page.getByRole("button", {
        name: catalogs[code].sendMessage,
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator(".chat-sdk")).toHaveAttribute(
      "dir",
      ["ar", "fa", "ur"].includes(code) ? "rtl" : "ltr",
    );
  }
  await page.evaluate(() => {
    (document.querySelector("chat-widget") as ChatWidgetElementApi).language =
      "vi";
  });
  await page
    .getByRole("button", { name: "Xem trước note.txt", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "File content stays unchanged",
  );
  await page.evaluate(() => {
    document.querySelector("chat-widget")!.setAttribute("language", "ar");
  });
  await expect(
    page.getByRole("button", { name: catalogs.ar.closePreview, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(
    "File content stays unchanged",
  );
  await page.screenshot({ path: "artifacts/i18n-arabic-preview.png" });
  await page
    .getByRole("button", { name: catalogs.ar.closePreview, exact: true })
    .click();
  await page.evaluate(async () => {
    await (
      document.querySelector("chat-widget") as ChatWidgetElementApi
    ).updateOptions({
      language: "vi",
      translations: { vi: { sendMessage: "Gửi theo dự án" } },
    });
  });
  await expect(
    page.getByRole("button", { name: "Gửi theo dự án", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "liveMarker"))).toBe(
    "same-page",
  );
  await page.screenshot({ path: "artifacts/i18n-vietnamese.png" });
});
test("React language prop updates immediately while a response is streaming", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Streaming language switch");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("button", { name: "Stop generation", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("vi");
  await expect(
    page.getByRole("button", { name: "Dừng tạo nội dung", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".chat-message--user")).toContainText(
    "Streaming language switch",
  );
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "hoàn tất",
  );
  await page
    .getByRole("textbox", { name: "Tin nhắn", exact: true })
    .fill("Bản nháp giữ nguyên");
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("ja");
  await expect(
    page.getByRole("textbox", { name: "メッセージ", exact: true }),
  ).toHaveValue("Bản nháp giữ nguyên");
});
test("host data and callbacks update the widget without service calls", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/vanilla.html");
  await page.getByRole("textbox", { name: "Message", exact: true }).waitFor();
  await page.evaluate(async () => {
    const path = "/packages/chat-ui/src/index.ts";
    const sdk = await import(path);
    const old = document.querySelector("chat-widget") as ChatWidgetElementApi;
    old.options?.engine?.dispose();
    old.remove();
    Reflect.set(window, "serviceCalls", 0);
    const denied = () => {
      Reflect.set(
        window,
        "serviceCalls",
        Number(Reflect.get(window, "serviceCalls")) + 1,
      );
      throw new Error("SDK attempted a service call");
    };
    window.fetch = denied;
    window.WebSocket = denied as unknown as typeof WebSocket;
    window.EventSource = denied as unknown as typeof EventSource;
    sdk.registerChatWidget();
    const widget = document.createElement("chat-widget");
    widget.style.cssText = "display:block;height:90vh";
    const conversations = [
      { id: "host", title: "Host supplied conversation", updatedAt: "" },
    ];
    let messages: ChatMessage[] = [];
    widget.options = {
      data: { conversations, messages, activeConversationId: "host" },
      actions: {
        send: async (payload) => {
          Reflect.set(window, "lastHostPayload", payload.content);
          messages = [
            {
              id: payload.userMessageId,
              conversationId: "host",
              role: "user",
              content: payload.content,
              status: "completed",
              attachments: payload.attachments,
              createdAt: new Date().toISOString(),
            },
            {
              id: payload.assistantMessageId,
              conversationId: "host",
              role: "assistant",
              content: "Host streaming",
              status: "streaming",
              attachments: [],
              createdAt: new Date().toISOString(),
            },
          ];
          await widget.updateOptions({ data: { messages: [...messages] } });
          await new Promise((resolve) => setTimeout(resolve, 35));
          messages = messages.map((message) =>
            message.role === "assistant"
              ? {
                  ...message,
                  content: "Host supplied response",
                  status: "completed",
                }
              : message,
          );
          await widget.updateOptions({ data: { messages: [...messages] } });
        },
      },
    };
    document.querySelector("#host")!.append(widget);
  });
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Host handles this");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "Host supplied response",
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "lastHostPayload")),
  ).toBe("Host handles this");
  await page.evaluate(async () => {
    const widget = document.querySelector(
      "chat-widget",
    ) as ChatWidgetElementApi;
    await widget.updateOptions({
      data: {
        conversations: [
          { id: "host", title: "Updated history from app", updatedAt: "" },
        ],
      },
    });
  });
  await expect(page.locator(".chat-header strong")).toHaveText(
    "Updated history from app",
  );
  expect(await page.evaluate(() => Reflect.get(window, "serviceCalls"))).toBe(
    0,
  );
  const rejected = await page.evaluate(async () => {
    const widget = document.querySelector(
      "chat-widget",
    ) as ChatWidgetElementApi;
    try {
      await widget.updateOptions({
        backend: { apiKey: "must-not-be-stored" },
      } as unknown as Partial<
        import("../../packages/chat-ui/src/types").WidgetOptions
      >);
      return false;
    } catch {
      return !("backend" in widget.options!);
    }
  });
  expect(rejected).toBe(true);
});
test("attachment previews require supplied bytes or a host loader, never fetch a private URL", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/vanilla.html");
  await page.getByRole("textbox", { name: "Message", exact: true }).waitFor();
  await page.evaluate(async () => {
    const path = "/packages/chat-ui/src/index.ts";
    await import(path);
    const old = document.querySelector("chat-widget") as ChatWidgetElementApi;
    old.options?.engine?.dispose();
    old.remove();
    Reflect.set(window, "previewFetches", 0);
    window.fetch = () => {
      Reflect.set(window, "previewFetches", 1);
      throw new Error("Unexpected file fetch");
    };
    const widget = document.createElement("chat-widget");
    widget.style.cssText = "display:block;height:90vh";
    widget.options = {
      data: {
        conversations: [{ id: "files", title: "Files", updatedAt: "" }],
        activeConversationId: "files",
        messages: [
          {
            id: "file-message",
            conversationId: "files",
            role: "assistant",
            content: "Host file",
            status: "completed",
            createdAt: new Date().toISOString(),
            attachments: [
              {
                id: "private",
                name: "private.txt",
                type: "text/plain",
                size: 4,
                url: "https://private.test/file",
                status: "uploaded",
                progress: 100,
              },
            ],
          },
        ],
      },
    };
    document.querySelector("#host")!.append(widget);
  });
  await page
    .getByRole("button", { name: "Preview private.txt", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "File data is unavailable",
  );
  expect(await page.evaluate(() => Reflect.get(window, "previewFetches"))).toBe(
    0,
  );
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await page.evaluate(async () => {
    await (
      document.querySelector("chat-widget") as ChatWidgetElementApi
    ).updateOptions({
      filePreview: {
        loadFile: async () =>
          new Blob(["Host loaded bytes"], { type: "text/plain" }),
      },
    });
  });
  await page
    .getByRole("button", { name: "Preview private.txt", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Host loaded bytes");
  expect(await page.evaluate(() => Reflect.get(window, "previewFetches"))).toBe(
    0,
  );
});
