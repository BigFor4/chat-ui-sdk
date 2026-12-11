import { test, expect } from "@playwright/test";
import type { AssistantController } from "../../packages/chat-ui/src/assistant";
import type { PageInspector } from "../../packages/chat-ui/src/assistant/snapshot";
import type { ToolRequest } from "../../packages/chat-ui/src/assistant/protocol";
declare global {
  interface Window {
    assistant: AssistantController;
    inspector: PageInspector;
    controller: AbortController;
    execute: (name: string, input: ToolRequest["input"]) => Promise<unknown>;
  }
}
const fixture = "/tests/fixtures/assistant.html";
async function ready(page: import("@playwright/test").Page, suffix = "") {
  await page.goto(fixture + suffix);
  await expect(page.getByLabel("Project name")).toBeVisible();
  await page.waitForFunction(() => !!window.assistant);
}
test("drawer shortcut, focus trap, theme, push and mobile layout", async ({
  page,
}) => {
  await ready(page, "?mode=push");
  await page.getByRole("button", { name: "Open AI assistant" }).click();
  await expect(
    page.getByRole("complementary", { name: "Esti-mate Assistant" }),
  ).toBeVisible();
  await expect(page.getByLabel("Message the assistant")).toBeFocused();
  await page.getByLabel("Message the assistant").press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Close assistant", exact: true }),
  ).toBeFocused();
  expect(
    await page
      .locator("#app")
      .evaluate((el) => (el as HTMLElement).style.marginLeft),
  ).toBe("360px");
  await page.getByRole("separator", { name: "Resize assistant" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#app")).toHaveCSS("margin-left", "376px");
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .focus();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator(".panel")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: "artifacts/assistant-desktop-dark.png" });
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Open AI assistant" }),
  ).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Message the assistant")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("#app")).toHaveCSS("margin-left", "0px");
  await page.screenshot({ path: "artifacts/assistant-mobile-light.png" });
});
test("snapshot excludes secrets, includes open shadow and same-origin iframe, and ids remain stable", async ({
  page,
}) => {
  await ready(page);
  const first = await page.evaluate(() => window.inspector.snapshot());
  const second = await page.evaluate(() => window.inspector.snapshot());
  expect(JSON.stringify(first)).not.toContain("SECRET");
  expect(first.elements.some((e) => e.name === "Project name")).toBe(true);
  expect(first.elements.some((e) => e.name === "Shadow field")).toBe(true);
  expect(first.elements.some((e) => e.name === "Frame field")).toBe(true);
  expect(first.elements.map((e) => e.id)).toEqual(
    second.elements.map((e) => e.id),
  );
});
test("executor click/type/select/check update real controlled React state; submit requires consent", async ({
  page,
}) => {
  await ready(page);
  const ids = await page.evaluate(() =>
    Object.fromEntries(
      window.inspector.snapshot().elements.map((e) => [e.name, e.id]),
    ),
  );
  await page.evaluate(
    (id) => window.execute("click", { id }),
    ids["Open project"],
  );
  await expect(page.locator("#result")).toHaveText("Opened");
  await page.evaluate(
    (id) => window.execute("type", { id, text: "Electrical project" }),
    ids["Project name"],
  );
  await page.evaluate(
    (id) => window.execute("select", { id, value: "b" }),
    ids["Project type"],
  );
  await page.evaluate(
    (id) => window.execute("check", { id, checked: true }),
    ids["Approved"],
  );
  await expect(page.locator("output")).toHaveText("Electrical project|b|true");
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  const pending = page.evaluate(
    (id) => window.execute("click", { id }),
    ids["Save project"],
  );
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.locator("#result")).toHaveText("Opened");
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await pending;
  await expect(page.locator("#result")).toHaveText(
    "Saved Electrical project b true",
  );
});
test("refusal and cancellation prevent action; deny policy is checked after snapshot", async ({
  page,
}) => {
  await ready(page);
  const ids = await page.evaluate(() =>
    Object.fromEntries(
      window.inspector.snapshot().elements.map((e) => [e.name, e.id]),
    ),
  );
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  const denied = page.evaluate(
    (id) =>
      window.execute("click", { id }).then(
        () => "",
        (e) => e.message,
      ),
    ids["Save project"],
  );
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  expect(await denied).toContain("declined");
  const pending = page.evaluate(
    (id) =>
      window.execute("click", { id }).then(
        () => "",
        (e) => e.message,
      ),
    ids["Save project"],
  );
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.evaluate(() => window.controller.abort());
  expect(await pending).toBeTruthy();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator("#result")).toHaveText("");
  const result = await page.evaluate((id) => {
    document.querySelector("#open")!.setAttribute("data-ai-ignore", "");
    window.controller = new AbortController();
    return window.execute("click", { id }).then(
      () => "",
      (e) => e.message,
    );
  }, ids["Open project"]);
  expect(result).toContain("blocked");
});
test("controller streams, executes tool request and posts result; stop interrupts pending confirmation", async ({
  page,
}) => {
  let posted = false;
  await page.route(/\/api\/ai\/conversations(?:\/|\?|$)/, async (route) => {
    const method = route.request().method();
    await route.fulfill({
      json:
        method === "POST"
          ? {
              id: "c1",
              title: "Chat",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : { isHistoryArray: [] },
    });
  });
  await page.route("**/api/ai/runs/r1/tool-results", async (route) => {
    posted = route.request().postDataJSON().result.ok === true;
    await route.fulfill({ json: { ok: true } });
  });
  await ready(page);
  const id = await page.evaluate(
    () =>
      window.inspector
        .snapshot()
        .elements.find((e) => e.name === "Open project")!.id,
  );
  await page.route("**/api/ai/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: [
        {
          type: "message_start",
          runId: "r1",
          messageId: "m1",
          conversationId: "c1",
        },
        { type: "text_delta", text: "**Đang mở** dự án." },
        {
          type: "tool_request",
          runId: "r1",
          tool: { id: "t1", name: "click", input: { id } },
        },
        { type: "text_delta", text: "\nĐã mở." },
        { type: "message_end", status: "completed" },
      ]
        .map((e) => `data: ${JSON.stringify(e)}\n\n`)
        .join(""),
    }),
  );
  await page.getByRole("button", { name: "Open AI assistant" }).click();
  await page.getByLabel("Message the assistant").fill("Mở dự án");
  await page.getByLabel("Message the assistant").press("Enter");
  await expect(page.locator("#result")).toHaveText("Opened");
  await expect(page.getByRole("log")).toContainText("Đã mở.");
  expect(posted).toBe(true);
  await page.screenshot({ path: "artifacts/assistant-stream-tools.png" });
  const save = await page.evaluate(
    () =>
      window.inspector
        .snapshot()
        .elements.find((e) => e.name === "Save project")!.id,
  );
  await page.route("**/api/ai/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: [
        {
          type: "message_start",
          runId: "r1",
          messageId: "m2",
          conversationId: "c1",
        },
        { type: "text_delta", text: "Đang chuẩn bị lưu." },
        {
          type: "tool_request",
          runId: "r1",
          tool: { id: "t2", name: "click", input: { id: save } },
        },
      ]
        .map((e) => `data: ${JSON.stringify(e)}\n\n`)
        .join(""),
    }),
  );
  await page.route("**/api/ai/runs/r1/stop", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.getByLabel("Message the assistant").fill("Lưu");
  await page.getByLabel("Message the assistant").press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.evaluate(() => window.assistant.stop());
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("log")).toContainText("Response interrupted");
  await expect(page.locator("#result")).toHaveText("Opened");
});

test("IndexedDB history persists, searches message content, paginates and isolates users", async ({
  page,
}) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const modulePath = "/packages/chat-ui/src/assistant/history.ts";
    const { IndexedDBHistory } = await import(modulePath);
    const a = new IndexedDBHistory({
      endpoint: "/api/ai/chat",
      userId: "history-a",
    });
    const b = new IndexedDBHistory({
      endpoint: "/api/ai/chat",
      userId: "history-b",
    });
    await a.delete();
    await b.delete();
    const conversation = await a.create();
    const messages = Array.from({ length: 45 }, (_, i) => ({
      id: String(i),
      role: i % 2 ? "assistant" : "user",
      content: "quote-content-" + i,
      status: "completed",
      createdAt: new Date().toISOString(),
    }));
    await a.save(conversation.id, messages);
    await a.patch(conversation.id, { title: "Electrical quote", pinned: true });
    const list = await a.list("quote-content-44"),
      recent = await a.messages(conversation.id),
      earlier = await a.messages(conversation.id, recent.cursor);
    const other = await b.list();
    await a.close();
    const reopened = new IndexedDBHistory({
      endpoint: "/api/ai/chat",
      userId: "history-a",
    });
    const persisted = await reopened.list();
    await reopened.delete();
    const cleared = await reopened.list();
    await reopened.close();
    await b.close();
    return { list, recent, earlier, other, persisted, cleared };
  });
  expect(result.list[0]).toMatchObject({
    title: "Electrical quote",
    pinned: true,
  });
  expect(result.recent.items).toHaveLength(40);
  expect(result.earlier.items).toHaveLength(5);
  expect(result.other).toHaveLength(0);
  expect(result.persisted).toHaveLength(1);
  expect(result.cleared).toHaveLength(0);
});

test("safety policy blocks external/denied links, ignored shadow descendants and sensitive autocomplete", async ({
  page,
}) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const root = document.querySelector("#app")!;
    const link = document.createElement("a");
    link.href = "https://example.test/steal";
    link.textContent = "External destination";
    root.append(link);
    const denied = document.createElement("a");
    denied.href = "/admin/users";
    denied.textContent = "Denied destination";
    root.append(denied);
    const secretHost = document.createElement("div");
    secretHost.dataset.aiIgnore = "";
    secretHost.attachShadow({ mode: "open" }).innerHTML =
      "<button>Hidden shadow control</button>";
    root.append(secretHost);
    const snap = window.inspector.snapshot(),
      errors = [];
    for (const label of ["External destination", "Denied destination"]) {
      const id = snap.elements.find((e) => e.name === label)!.id;
      errors.push(
        await window.execute("open_modal", { id }).then(
          () => "",
          (e) => e.message,
        ),
      );
    }
    return { snap, errors };
  });
  expect(result.errors.every((error) => error.includes("blocked"))).toBe(true);
  expect(JSON.stringify(result.snap)).not.toContain("Hidden shadow control");
  expect(JSON.stringify(result.snap)).not.toContain("SECRET_CARD");
});

test("overlay close keeps streaming and UI tools alive; only Stop cancels the turn", async ({
  page,
}) => {
  await ready(page);
  await page.evaluate(() => {
    const state = {
      writer: undefined as
        | ReadableStreamDefaultController<Uint8Array>
        | undefined,
      aborted: 0,
      stopped: 0,
      tools: 0,
    };
    Object.assign(window, { streamHarness: state });
    const original = window.fetch;
    window.fetch = async (url, init) => {
      const path = String(url);
      if (path.endsWith("/chat"))
        return new Response(
          new ReadableStream<Uint8Array>({
            start(writer) {
              state.writer = writer;
              init?.signal?.addEventListener(
                "abort",
                () => {
                  state.aborted++;
                  writer.error(new DOMException("Aborted", "AbortError"));
                },
                { once: true },
              );
              for (const event of [
                {
                  type: "message_start",
                  runId: "background",
                  messageId: "answer",
                  conversationId: "chat",
                },
                { type: "text_delta", text: "First part. " },
              ])
                writer.enqueue(
                  new TextEncoder().encode(
                    `data: ${JSON.stringify(event)}\n\n`,
                  ),
                );
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        );
      if (path.endsWith("/stop")) {
        state.stopped++;
        return Response.json({ ok: true });
      }
      if (path.endsWith("/tool-results")) {
        state.tools++;
        return Response.json({ ok: true });
      }
      if (path.includes("/conversations"))
        return Response.json(
          init?.method === "POST"
            ? {
                id: "chat",
                title: "Background chat",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : { isHistoryArray: [] },
        );
      return original(url, init);
    };
  });
  const before = await page.locator("#app").boundingBox();
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await page
    .getByLabel("Message the assistant")
    .fill("Open project and keep working");
  await page.getByLabel("Message the assistant").press("Enter");
  await expect(page.getByRole("log")).toContainText("First part.");
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await expect(page.locator(".panel")).not.toBeVisible();
  expect(await page.locator("#app").boundingBox()).toEqual(before);
  await page.evaluate(() => window.assistant.setVisible(false));
  await expect(
    page.getByRole("button", { name: "Open AI assistant", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() => {
    const state = (
      window as unknown as {
        streamHarness: { writer: ReadableStreamDefaultController<Uint8Array> };
      }
    ).streamHarness;
    const id = window.inspector
      .snapshot()
      .elements.find((e) => e.name === "Open project")!.id;
    state.writer.enqueue(
      new TextEncoder().encode(
        `data: ${JSON.stringify({ type: "tool_request", runId: "background", tool: { id: "tool", name: "click", input: { id } } })}\n\n`,
      ),
    );
    state.writer.enqueue(
      new TextEncoder().encode(
        `data: ${JSON.stringify({ type: "text_delta", text: "Second part arrived while hidden." })}\n\n`,
      ),
    );
  });
  await expect(page.locator("#result")).toHaveText("Opened");
  await expect(page.locator(".messages")).toContainText(
    "Second part arrived while hidden.",
  );
  await expect(page.locator(".panel")).not.toBeVisible();
  const state = await page.evaluate(() => {
    const state = (
      window as unknown as {
        streamHarness: { aborted: number; stopped: number; tools: number };
      }
    ).streamHarness;
    return {
      aborted: state.aborted,
      stopped: state.stopped,
      tools: state.tools,
    };
  });
  expect(state).toEqual({ aborted: 0, stopped: 0, tools: 1 });
  await page.evaluate(() => window.assistant.setVisible(true));
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await expect(page.getByRole("log")).toContainText(
    "Second part arrived while hidden.",
  );
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page.locator(".status")).toContainText("Press Stop");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".messages")).toContainText("Response interrupted");
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { streamHarness: { stopped: number } })
          .streamHarness.stopped,
    ),
  ).toBe(1);
});

test("closing a pending confirmation hides it without refusing or stopping the action", async ({
  page,
}) => {
  await ready(page);
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  const id = await page.evaluate(
    () =>
      window.inspector
        .snapshot()
        .elements.find((e) => e.name === "Save project")!.id,
  );
  const pending = page.evaluate((id) => window.execute("click", { id }), id);
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await expect(page.locator(".confirmation")).not.toBeVisible();
  await expect(page.locator(".launcher")).toHaveClass(/needs-confirmation/);
  await expect(page.locator("#result")).toHaveText("");
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await pending;
  await expect(page.locator("#result")).toHaveText("Saved  a false");
});

test("one history metadata request lists all titles, lazy-loads only the selected chat and caches reopen", async ({
  page,
}) => {
  let lists = 0;
  const loaded: string[] = [];
  const conversations = Array.from({ length: 75 }, (_, i) => ({
    id: `c-${i}`,
    title: `Conversation ${i}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));
  await page.route(/\/api\/ai\/conversations(?:\/|\?|$)/, async (route) => {
    const match = new URL(route.request().url()).pathname.match(
      /\/conversations\/([^/]+)\/messages$/,
    );
    if (match) {
      loaded.push(match[1]);
      await route.fulfill({
        json: {
          items: [
            {
              id: "old-message",
              role: "assistant",
              content: "Loaded selected chat",
              status: "completed",
              createdAt: new Date().toISOString(),
            },
          ],
        },
      });
    } else {
      lists++;
      await route.fulfill({ json: { isHistoryArray: conversations } });
    }
  });
  await ready(page);
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator(".history-title")).toHaveCount(75);
  await expect(
    page.getByRole("button", { name: "Load more conversations" }),
  ).toHaveCount(0);
  expect(loaded).toEqual([]);
  expect(lists).toBe(1);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  expect(lists).toBe(1);
  await page
    .getByRole("button", { name: "Conversation 74", exact: true })
    .click();
  await expect(page.getByRole("log")).toContainText("Loaded selected chat");
  expect(loaded).toEqual(["c-74"]);
});

test("narrow assistant header reserves icon space and overlay preserves the page geometry", async ({
  page,
}) => {
  await ready(page);
  await page.evaluate(() => {
    window.assistant.destroy();
  });
  const modulePath = "/packages/chat-ui/src/assistant/index.ts";
  await page.evaluate(async (modulePath) => {
    const { ChatUISDK } = await import(modulePath);
    window.assistant = ChatUISDK.init({
      endpoint: "/api/ai/chat",
      mode: "overlay",
      width: 280,
      title: "An exceptionally long assistant conversation title",
      branding: { logoUrl: "/does-not-matter.png" },
    });
  }, modulePath);
  const before = await page.locator("#app").boundingBox();
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  const geometry = await page.locator(".panel header").evaluate((header) => {
    const title = header.querySelector(".brand")!.getBoundingClientRect();
    const icons = Array.from(header.querySelectorAll("button")).map((button) =>
      button.getBoundingClientRect().toJSON(),
    );
    return { title: title.toJSON(), icons };
  });
  expect(geometry.title.right).toBeLessThanOrEqual(geometry.icons[0].left);
  for (let i = 1; i < geometry.icons.length; i++)
    expect(geometry.icons[i - 1].right).toBeLessThanOrEqual(
      geometry.icons[i].left,
    );
  expect(await page.locator("#app").boundingBox()).toEqual(before);
  await page.screenshot({ path: "artifacts/assistant-overlay-narrow.png" });
});

test("legacy IndexedDB transcripts migrate into a separate metadata index and message store", async ({
  page,
}) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const name = "ai-assistant:legacy-migration";
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("conversations", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = old.transaction("conversations", "readwrite");
      tx.objectStore("conversations").put({
        id: "legacy",
        title: "Legacy chat",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        expiresAt: Date.now() + 60000,
        messages: [
          {
            id: "m",
            role: "user",
            content: "Legacy transcript body",
            status: "completed",
            createdAt: new Date().toISOString(),
          },
        ],
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    old.close();
    const path = "/packages/chat-ui/src/assistant/history.ts";
    const { IndexedDBHistory } = await import(path);
    const history = new IndexedDBHistory({
      endpoint: "/api/ai/chat",
      userId: "legacy-migration",
    });
    const list = await history.list(),
      messages = await history.messages("legacy");
    await history.close();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const index = await new Promise<unknown>((resolve, reject) => {
      const req = db
        .transaction("historyIndex", "readonly")
        .objectStore("historyIndex")
        .get("legacy-migration");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const stores = Array.from(db.objectStoreNames);
    db.close();
    return { list, messages, index, stores };
  });
  expect(result.list).toHaveLength(1);
  expect(result.messages.items[0].content).toBe("Legacy transcript body");
  expect(JSON.stringify(result.index)).not.toContain("Legacy transcript body");
  expect(result.stores.sort()).toEqual(["historyIndex", "messages"]);
});

test("launcher defaults bottom-left, drags without opening, remembers location and clamps on mobile", async ({
  page,
}) => {
  await ready(page);
  const button = page.getByRole("button", {
    name: "Open AI assistant",
    exact: true,
  });
  const initial = (await button.boundingBox())!;
  expect(initial.x).toBe(16);
  expect(initial.y + initial.height).toBe(page.viewportSize()!.height - 16);
  await page.mouse.move(initial.x + 25, initial.y + 25);
  await page.mouse.down();
  await page.mouse.move(340, 240, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".panel")).not.toBeVisible();
  const moved = (await button.boundingBox())!;
  expect(moved.x).toBeGreaterThan(250);
  expect(moved.y).toBeLessThan(300);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("chat-ui-sdk:launcher-position:default"),
    ),
  ).toBeTruthy();
  await page.reload();
  await page.waitForFunction(() => !!window.assistant);
  const restored = (await button.boundingBox())!;
  expect(Math.abs(restored.x - moved.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(restored.y - moved.y)).toBeLessThanOrEqual(1);
  await button.focus();
  await page.keyboard.press("Alt+ArrowRight");
  expect((await button.boundingBox())!.x).toBeGreaterThan(restored.x);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = (await button.boundingBox())!;
  expect(mobile.x).toBeGreaterThanOrEqual(16);
  expect(mobile.x + mobile.width).toBeLessThanOrEqual(374);
  await button.click();
  await expect(page.getByLabel("Message the assistant")).toBeVisible();
});

test("header supports host auto-sizing, route replacement, fixed sizing and project chrome colors", async ({
  page,
}) => {
  await ready(page);
  await page.route(/\/api\/ai\/conversations(?:\/|\?|$)/, (route) =>
    route.fulfill({ json: { isHistoryArray: [] } }),
  );
  await page.evaluate(async () => {
    window.assistant.destroy();
    const header = document.createElement("header");
    header.id = "project-header";
    header.style.cssText =
      "height:52px;position:fixed;top:0;left:0;width:100%;background:#313b47";
    document.body.append(header);
    const modulePath = "/packages/chat-ui/src/assistant/index.ts";
    const { ChatUISDK } = await import(modulePath);
    window.assistant = ChatUISDK.init({
      endpoint: "/api/ai/chat",
      header: {
        height: "auto",
        hostSelector: "#project-header",
        fallbackHeight: 60,
      },
      appearance: { chrome: { background: "#313b47", text: "#fff" } },
      width: 280,
    });
  });
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await expect(page.locator(".panel header")).toHaveCSS("height", "52px");
  await expect(page.locator(".panel header")).toHaveCSS(
    "background-color",
    "rgb(49, 59, 71)",
  );
  await expect(page.locator(".panel header")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await page.evaluate(() => {
    (document.querySelector("#project-header") as HTMLElement).style.height =
      "76px";
  });
  await expect(page.locator(".panel header")).toHaveCSS("height", "76px");
  await page.getByRole("button", { name: "History", exact: true }).click();
  const positions = await page.evaluate(() => {
    const root = document.querySelector("[data-ai-assistant]")!.shadowRoot!;
    return {
      header: root.querySelector(".panel header")!.getBoundingClientRect()
        .bottom,
      history: root.querySelector(".history")!.getBoundingClientRect().top,
    };
  });
  expect(positions.header).toBe(positions.history);
  await page.evaluate(() => {
    document.querySelector("#project-header")!.remove();
    const replacement = document.createElement("header");
    replacement.id = "project-header";
    replacement.style.height = "48px";
    document.body.append(replacement);
  });
  await expect(page.locator(".panel header")).toHaveCSS("height", "48px");
  await page.evaluate(async () => {
    window.assistant.destroy();
    const modulePath = "/packages/chat-ui/src/assistant/index.ts";
    const { ChatUISDK } = await import(modulePath);
    window.assistant = ChatUISDK.init({
      endpoint: "/api/ai/chat",
      header: { height: 44 },
    });
  });
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await expect(page.locator(".panel header")).toHaveCSS("height", "44px");
});

test("read-only executor rejects every mutating action even on an allowed route", async ({
  page,
}) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    window.assistant.options.agent!.readOnly = true;
    const id = window.inspector
      .snapshot()
      .elements.find((e) => e.name === "Project name")!.id;
    const errors: string[] = [];
    for (const name of [
      "click",
      "type",
      "select",
      "check",
      "press_key",
      "navigate",
      "hover",
      "open_modal",
      "close_modal",
    ]) {
      try {
        await window.execute(name, {
          id,
          text: "Changed",
          path: "/home",
          key: "Enter",
        });
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    const snapshot = await window.execute("read_page", {});
    return {
      errors,
      snapshot,
      value: (document.querySelector("#react input") as HTMLInputElement).value,
    };
  });
  expect(result.errors).toHaveLength(9);
  expect(result.errors.every((message) => message.includes("read-only"))).toBe(
    true,
  );
  expect(result.value).not.toBe("Changed");
  expect(result.snapshot).toBeTruthy();
});

test("host origin hint is sent with the first full-chat message without changing the actual page snapshot", async ({
  page,
}) => {
  await ready(page);
  const sent: { originUrl?: string; snapshot?: { url: string } }[] = [];
  await page.route("**/api/ai/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/ai/chat") {
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        contentType: "text/event-stream",
        body: 'data: {"type":"text_delta","text":"Read only reply."}\n\ndata: {"type":"message_end","status":"completed"}\n\n',
      });
    }
    if (path === "/api/ai/conversations" && route.request().method() === "POST")
      return route.fulfill({
        json: {
          id: "origin-chat",
          title: "New chat",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    return route.fulfill({ json: { isHistoryArray: [] } });
  });
  await page.evaluate(() => {
    window.assistant.options.getOriginUrl = () => "/takeoff/" + "a".repeat(24);
  });
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await page
    .getByLabel("Message the assistant")
    .fill("How many downlights here?");
  await page.getByLabel("Message the assistant").press("Enter");
  await expect(page.getByRole("log")).toContainText("Read only reply.");
  expect(sent[0].originUrl).toBe("/takeoff/" + "a".repeat(24));
  expect(sent[0].snapshot?.url).toBe("/tests/fixtures/assistant.html");
});

test("full page shares preload and reuses metadata, with explicit refresh", async ({
  page,
}) => {
  let lists = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/ai\/conversations\?/, async (route) => {
    lists++;
    if (lists === 1) await gate;
    await route.fulfill({
      json: {
        isHistoryArray: [
          {
            id: "cached",
            title: `List ${lists}`,
            createdAt: "now",
            updatedAt: "now",
          },
        ],
      },
    });
  });
  await ready(page);
  await page.evaluate(() => {
    void window.assistant.preloadHistory();
    void window.assistant.prepareFullPage();
  });
  await page
    .getByRole("button", { name: "Open AI assistant", exact: true })
    .click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect.poll(() => lists).toBe(1);
  release();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (() => {
          let title: string | undefined;
          const off = window.assistant.subscribe((data) => {
            title = data.conversations?.[0]?.title;
          });
          off();
          return title;
        })(),
      ),
    )
    .toBe("List 1");
  await page.evaluate(async () => {
    await window.assistant.prepareFullPage();
    await window.assistant.prepareFullPage();
  });
  expect(lists).toBe(1);
  await page.evaluate(() => window.assistant.widgetActions().refreshHistory!());
  expect(lists).toBe(2);
});

test("stale cached history stays available while revalidating", async ({
  page,
}) => {
  let lists = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/ai\/conversations\?/, async (route) => {
    if (++lists === 2) await gate;
    await route.fulfill({
      json: {
        isHistoryArray: [
          {
            id: "cached",
            title: `List ${lists}`,
            createdAt: "now",
            updatedAt: "now",
          },
        ],
      },
    });
  });
  await ready(page);
  await page.evaluate(async () => {
    await window.assistant.preloadHistory();
    const now = Date.now;
    Date.now = () => now() + 31_000;
    void window.assistant.prepareFullPage();
  });
  await expect.poll(() => lists).toBe(2);
  const snapshot = await page.evaluate(() => {
    let data: { title?: string; loading?: boolean } = {};
    const off = window.assistant.subscribe((value) => {
      data = {
        title: value.conversations?.[0]?.title,
        loading: value.historyLoading,
      };
    });
    off();
    return data;
  });
  expect(snapshot).toEqual({ title: "List 1", loading: false });
  release();
  await page.evaluate(() => window.assistant.prepareFullPage());
  expect(lists).toBe(2);
});

for (const width of [1440, 390])
  test(`drawer uses host branding with generic fallback at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const brand of ["Acme", "Nova"]) {
      await ready(page, "?brand=" + brand);
      await page
        .getByRole("button", { name: "Open AI assistant", exact: true })
        .click();
      await expect(
        page.getByRole("dialog", { name: brand + " helper", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Welcome to " + brand }),
      ).toBeVisible();
      await expect(page.locator(".welcome p")).toHaveText(
        "Ask about your " + brand + " workspace.",
      );
      await expect(
        page.getByRole("textbox", { name: brand + " question" }),
      ).toHaveAttribute("placeholder", "Ask " + brand + "…");
      await expect(page.locator(".panel")).not.toContainText("Esti-mate");
      await expect(page.locator(".panel")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
      if (brand === "Nova")
        await page.screenshot({
          path: `artifacts/drawer-host-branding-${width}.png`,
        });
    }
    await ready(page, "?brand=generic");
    await page
      .getByRole("button", { name: "Open AI assistant", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Assistant", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".welcome h2")).toHaveText(
      "A little space for big ideas.",
    );
    await expect(page.locator(".panel")).not.toContainText(
      /Esti-mate|Nova|Acme/,
    );
  });
