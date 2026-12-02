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
import type {
  ChatEvent,
  ChatMessage,
  Conversation,
  Page,
} from "../../packages/chat-ui/src/types";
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
  await page.locator("input[type=file]").setInputFiles({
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
test("API, auth, upload, history and SSE webhook bridge URLs change live", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/vanilla.html");
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeEnabled();
  const cid = await page.evaluate(
    () =>
      (document.querySelector("chat-widget") as ChatWidgetElementApi).options!
        .engine.activeId,
  );
  const requests: { url: string; token: string | undefined }[] = [];
  await page.route(/^https:\/\/backend-[ab]\.test\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    requests.push({ url: url.href, token: request.headers()["authorization"] });
    let data: unknown;
    if (url.pathname.endsWith("/conversations"))
      data = {
        items: [
          {
            id: cid,
            title: "Same project",
            updatedAt: new Date().toISOString(),
          },
        ],
      };
    else if (url.pathname.endsWith("/history")) data = { items: [] };
    else if (url.pathname.endsWith("/upload"))
      data = { id: "remote", url: `${url.origin}/file.txt` };
    else {
      const payload = request.postDataJSON();
      const event = {
        type: "message.delta",
        conversationId: payload.conversationId,
        messageId: payload.assistantMessageId,
        delta: `Reply ${url.hostname} ${url.pathname}`,
      };
      if (url.pathname === "/webhook-bridge") {
        await route.fulfill({
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify([event])}\n\n`,
        });
        return;
      }
      data = [event];
    }
    await route.fulfill({ json: data });
  });
  const update = async (baseUrl: string, prefix: string, bridge = false) =>
    page.evaluate(
      async ({ baseUrl, prefix, bridge }) => {
        await (
          document.querySelector("chat-widget") as ChatWidgetElementApi
        ).updateOptions({
          backend: {
            api: {
              baseUrl,
              tokenProvider: () =>
                baseUrl.includes("-a.") ? "token-A" : "token-B",
            },
            endpoints: {
              sendMessage: `${prefix}/send`,
              upload: `${prefix}/upload`,
              history: `${prefix}/history`,
              conversations: `${prefix}/conversations`,
              ...(bridge ? { webhookEvents: "/webhook-bridge" } : {}),
            },
            transport: { type: bridge ? "sse" : "http" },
            parseEvents: (data) => data as ChatEvent[],
            parseUpload: (data) => data as { id: string; url: string },
            parseHistory: (data) => data as Page<ChatMessage>,
            parseConversations: (data) => data as Page<Conversation>,
            parseConversation: (data) => data as Conversation,
          },
        });
      },
      { baseUrl, prefix, bridge },
    );
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Saved draft");
  await update("https://backend-a.test", "/v1");
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("Saved draft");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "backend-a.test /v1/send",
  );
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Next backend");
  await update("https://backend-b.test", "/v2");
  await page.locator("input[type=file]").setInputFiles({
    name: "new.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("test"),
  });
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "backend-b.test /v2/send",
  );
  expect(
    requests.some(
      (request) => request.url === "https://backend-b.test/v2/upload",
    ),
  ).toBe(true);
  expect(
    requests
      .filter((request) => request.url.startsWith("https://backend-b"))
      .every((request) => request.token === "Bearer token-B"),
  ).toBe(true);
  await update("https://backend-b.test", "/v3", true);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Webhook bridge");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant")).toContainText(
    "/webhook-bridge",
  );
  expect(
    requests.some((request) =>
      request.url.startsWith("https://backend-b.test/v3/history?"),
    ),
  ).toBe(true);
});
test("WebSocket URL changes close the previous socket and use the new one", async ({
  page,
}) => {
  const closed: string[] = [],
    sent: string[] = [];
  for (const name of ["a", "b"])
    await page.routeWebSocket(`wss://socket-${name}.test/chat`, (socket) => {
      socket.onClose(() => closed.push(name));
      socket.onMessage((raw) => {
        const payload = JSON.parse(String(raw));
        if (payload.type !== "message.send") return;
        sent.push(name);
        socket.send(
          JSON.stringify([
            {
              type: "message.delta",
              conversationId: payload.conversationId,
              messageId: payload.assistantMessageId,
              delta: `Socket ${name}`,
            },
            {
              type: "message.completed",
              conversationId: payload.conversationId,
              messageId: payload.assistantMessageId,
            },
          ]),
        );
      });
    });
  await page.goto("/tests/fixtures/vanilla.html");
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeEnabled();
  const update = async (name: string) =>
    page.evaluate(async (name) => {
      const path = "/packages/chat-ui/src/core/index.ts";
      const sdk = await import(path);
      const engine = (
        document.querySelector("chat-widget") as ChatWidgetElementApi
      ).options!.engine;
      await engine.updateConfig({
        transport: new sdk.WebSocketTransport({
          url: `wss://socket-${name}.test/chat`,
          parse: (data: unknown) => data as ChatEvent[],
        }),
      });
    }, name);
  await update("a");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("First socket");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant").last()).toContainText(
    "Socket a",
  );
  await update("b");
  await expect.poll(() => closed).toContain("a");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Second socket");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");
  await expect(page.locator(".chat-message--assistant").last()).toContainText(
    "Socket b",
  );
  expect(sent).toEqual(["a", "b"]);
});
